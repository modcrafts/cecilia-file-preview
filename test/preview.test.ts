import { validatePluginManifest } from '@acidify/cecilia-plugin-sdk/vite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { decodePreviewBytes, looksBinary, parseContentRangeTotal, readResponseCapped } from '../src/decoder.ts';
import { tokenizeLine, tryPrettyJson } from '../src/highlight.ts';
import { buildCacheKey, clampMaxBytes } from '../src/main.ts';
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

  it('handles exact maxBytes vs maxBytes + 1 boundary cleanly', async () => {
    const exact = new Response(new Uint8Array(8192).fill(0x61), {
      status: 200,
      headers: { 'content-length': '8192' },
    });
    const resExact = await readResponseCapped(exact, 8192, 8192);
    assert.equal(resExact.bytes.byteLength, 8192);
    assert.equal(resExact.truncated, false);

    const over = new Response(new Uint8Array(8193).fill(0x61), {
      status: 200,
      headers: { 'content-length': '8193' },
    });
    const resOver = await readResponseCapped(over, 8192, 8193);
    assert.equal(resOver.bytes.byteLength, 8192);
    assert.equal(resOver.truncated, true);
    assert.equal(resOver.totalBytes, 8193);
  });
});

describe('config normalization and cache key limits', () => {
  it('clamps cardWidth, expandedWidth, and expandedMaxHeight safely', () => {
    const narrow = normalizeConfig({ cardWidth: 100, expandedWidth: 200, expandedMaxHeight: 100 });
    assert.equal(narrow.cardWidth, 320);
    assert.equal(narrow.expandedWidth, 460);
    assert.equal(narrow.expandedMaxHeight, 200);

    const inverted = normalizeConfig({ cardWidth: 680, expandedWidth: 500, expandedMaxHeight: 0 });
    assert.equal(inverted.cardWidth, 680);
    assert.equal(inverted.expandedWidth, 680);
    assert.equal(inverted.expandedMaxHeight, 0);

    const negative = normalizeConfig({ cardWidth: 9999, expandedWidth: 9999, expandedMaxHeight: -50 });
    assert.equal(negative.cardWidth, 760);
    assert.equal(negative.expandedWidth, 1100);
    assert.equal(negative.expandedMaxHeight, 0);
  });

  it('keeps hashed cache keys well under Cecilia 128-char limit and allows 8 KB peek', () => {
    const baseReq = {
      peer: { scene: 'friend' as const, uin: 2512110209 },
      fileId: `/very-long-c2c-file-id-${'a'.repeat(120)}`,
      hash: 'b'.repeat(96),
      outgoing: false,
      name: 'offpic.json',
      size: 20480,
      maxBytes: 8192,
    };
    const keyPeek = buildCacheKey(baseReq, 8192);
    const keyFull = buildCacheKey(baseReq, 102400);
    assert.equal(keyPeek.length, 67);
    assert.ok(keyPeek.length <= 128);
    assert.notEqual(keyPeek, keyFull);

    assert.equal(clampMaxBytes(8192), 8192);
    assert.equal(clampMaxBytes(1024), 4096);
    assert.equal(clampMaxBytes(9999999), 512 * 1024);
  });

  it('keeps manifest.json valid with declarative GitHub Release auto-update and matching version', () => {
    const manifestRaw = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    const pkgRaw = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version: string;
    };
    const manifest = validatePluginManifest(manifestRaw);

    assert.equal(manifest.id, 'file-preview');
    assert.equal(manifest.version, pkgRaw.version);
    assert.equal(manifest.minCeciliaVersion, '0.26.2');
    assert.deepEqual(manifest.update, {
      provider: 'github-release',
      repo: 'modcrafts/cecilia-file-preview',
      assetPattern: 'file-preview-*.zip',
    });
  });
});
