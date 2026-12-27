import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { decodePreviewBytes, looksBinary, parseContentRangeTotal, readResponseCapped } from '../src/decoder.ts';
import { tokenizeLine, tryPrettyJson } from '../src/highlight.ts';
import { classifyFileName, formatBytes, normalizeConfig } from '../src/shared.ts';

describe('classifyFileName', () => {
  it('classifies markdown, json, code, plain text, and special filenames', () => {
    assert.deepEqual(classifyFileName('README.md'), {
      previewable: true,
      kind: 'markdown',
      languageLabel: 'Markdown',
      syntax: 'markdown',
    });
    assert.deepEqual(classifyFileName('config.json'), {
      previewable: true,
      kind: 'json',
      languageLabel: 'JSON',
      syntax: 'json',
    });
    assert.deepEqual(classifyFileName('Dockerfile'), {
      previewable: true,
      kind: 'code',
      languageLabel: 'Dockerfile',
      syntax: 'code',
    });
    assert.equal(classifyFileName('archive.zip').previewable, false);
    assert.equal(classifyFileName('photo.png').previewable, false);
  });

  it('supports user-configured extraExtensions with or without leading dot', () => {
    const prisma = classifyFileName('schema.prisma', ['prisma']);
    assert.equal(prisma.previewable, true);
    assert.equal(prisma.languageLabel, 'PRISMA');

    const gql = classifyFileName('query.graphql', ['.GRAPHQL']);
    assert.equal(gql.previewable, true);
    assert.equal(gql.languageLabel, 'GRAPHQL');
  });
});

describe('highlight & JSON formatting', () => {
  it('formats minified JSON and gracefully skips truncated or invalid JSON', () => {
    const min = '{"a":1,"b":[true,null]}';
    const pretty = tryPrettyJson(min, false);
    assert.equal(pretty.isValidJson, true);
    assert.equal(pretty.differs, true);
    assert.equal(pretty.formatted, '{\n  "a": 1,\n  "b": [\n    true,\n    null\n  ]\n}');

    const truncated = tryPrettyJson(min, true);
    assert.equal(truncated.isValidJson, false);
    assert.equal(truncated.formatted, min);

    const invalid = tryPrettyJson('{ // comment\n "a": 1 }', false);
    assert.equal(invalid.isValidJson, false);
  });

  it('tokenizes JSON keys, strings, numbers, keywords, and comments', () => {
    const tokens = tokenizeLine('  "count": 42, // note', 'json');
    assert.ok(tokens.some((t) => t.kind === 'key' && t.value === '"count"'));
    assert.ok(tokens.some((t) => t.kind === 'number' && t.value === '42'));
    assert.ok(tokens.some((t) => t.kind === 'comment' && t.value === '// note'));
  });

  it('tokenizes YAML, Diff, and code lines', () => {
    const yaml = tokenizeLine('  enabled: true', 'yaml');
    assert.equal(yaml.find((t) => t.kind === 'key')?.value, 'enabled');
    assert.equal(yaml.find((t) => t.kind === 'keyword')?.value, 'true');

    const diff = tokenizeLine('+added line', 'diff');
    assert.equal(diff[0]?.kind, 'diff-add');
  });
});

describe('decoder & capped stream reader', () => {
  it('detects binary content while allowing UTF-16 BOM text', () => {
    assert.equal(looksBinary(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00])), true);
    // UTF-16LE BOM + "Hi"
    assert.equal(looksBinary(new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00])), false);
  });

  it('strips UTF-8 BOM and handles truncated multibyte UTF-8 tails cleanly', () => {
    // BOM + "你好" where the last byte of '好' (e5 a5 bd) is cut off
    const full = Buffer.from('\ufeff你好', 'utf8');
    const cut = full.subarray(0, full.byteLength - 1);
    const decoded = decodePreviewBytes(cut, true, full.byteLength);
    assert.equal(decoded.status, 'ok');
    assert.equal(decoded.text, '你');
    assert.equal(decoded.encoding, 'utf-8');
    assert.equal(decoded.truncated, true);
  });

  it('falls back to GB18030 for legacy Windows Chinese text files', () => {
    // "中文" in GB18030: D6 D0 CE C4
    const gbBytes = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]);
    const decoded = decodePreviewBytes(gbBytes, false, gbBytes.byteLength);
    assert.equal(decoded.status, 'ok');
    assert.equal(decoded.text, '中文');
    assert.equal(decoded.encoding, 'gb18030');
  });

  it('caps streamed response bytes even when server ignores Range header', async () => {
    let chunksPulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        if (chunksPulled > 20) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(4096).fill(0x61)); // 'a'
      },
    });
    const res = new Response(stream, { status: 200, headers: { 'content-length': String(20 * 4096) } });
    const capped = await readResponseCapped(res, 10_000, 20 * 4096);
    assert.equal(capped.bytes.byteLength, 10_000);
    assert.equal(capped.truncated, true);
    assert.equal(capped.totalBytes, 20 * 4096);
    assert.ok(chunksPulled <= 4, `expected early stream cancellation, got ${chunksPulled} chunks`);
  });

  it('parses Content-Range total and formats byte sizes', () => {
    assert.equal(parseContentRangeTotal('bytes 0-102400/5242880'), 5_242_880);
    assert.equal(parseContentRangeTotal('bytes 0-10/*'), null);
    assert.equal(formatBytes(1536), '1.5 KB');
    assert.equal(normalizeConfig({ maxPreviewKB: 9999 }).maxPreviewKB, 512);
  });
});
