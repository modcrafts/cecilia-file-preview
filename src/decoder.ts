import type { PreviewResult } from './shared.ts';

/** Trims a potentially incomplete trailing UTF-8 multibyte sequence when a buffer was sliced at a byte boundary. */
export function trimIncompleteUtf8Tail(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength === 0) return bytes;
  // Walk back up to 3 bytes looking for a multibyte UTF-8 lead byte.
  const len = bytes.byteLength;
  let i = len - 1;
  while (i >= Math.max(0, len - 4) && ((bytes[i] ?? 0) & 0xc0) === 0x80) {
    i -= 1;
  }
  const lead = bytes[i] ?? 0;
  let expectedLen = 1;
  if ((lead & 0x80) === 0) expectedLen = 1;
  else if ((lead & 0xe0) === 0xc0) expectedLen = 2;
  else if ((lead & 0xf0) === 0xe0) expectedLen = 3;
  else if ((lead & 0xf8) === 0xf0) expectedLen = 4;
  else return bytes.subarray(0, i);

  if (len - i < expectedLen) {
    return bytes.subarray(0, i);
  }
  return bytes;
}

/** Detects whether a byte buffer looks like binary content rather than human-readable text. */
export function looksBinary(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.byteLength, 8192);
  if (sampleLen === 0) return false;

  // UTF-16 BOMs are valid text files even though they contain NUL bytes.
  if (sampleLen >= 2) {
    const b0 = bytes[0];
    const b1 = bytes[1];
    if ((b0 === 0xff && b1 === 0xfe) || (b0 === 0xfe && b1 === 0xff)) {
      return false;
    }
  }

  let suspicious = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const byte = bytes[i] ?? 0;
    if (byte === 0x00) return true;
    // Control bytes outside tab (9), LF (10), VT (11), FF (12), CR (13), ESC (27).
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20 && byte !== 0x1b)) {
      suspicious += 1;
    }
  }
  return suspicious / sampleLen > 0.08;
}

/** Decodes raw file bytes into normalized UTF-8 text with BOM handling and GB18030 fallback. */
export function decodePreviewBytes(
  rawBytes: Uint8Array,
  truncated: boolean,
  totalBytes: number,
): PreviewResult {
  if (looksBinary(rawBytes)) {
    return { status: 'binary', reason: '文件内容为二进制数据，不支持文本预览' };
  }

  let encoding: 'utf-8' | 'gb18030' = 'utf-8';
  let text: string;

  const hasUtf16LeBom = rawBytes.byteLength >= 2 && rawBytes[0] === 0xff && rawBytes[1] === 0xfe;
  const hasUtf16BeBom = rawBytes.byteLength >= 2 && rawBytes[0] === 0xfe && rawBytes[1] === 0xff;

  if (hasUtf16LeBom) {
    const evenLen = rawBytes.byteLength - (rawBytes.byteLength % 2);
    text = new TextDecoder('utf-16le').decode(rawBytes.subarray(2, evenLen));
  } else if (hasUtf16BeBom) {
    const evenLen = rawBytes.byteLength - (rawBytes.byteLength % 2);
    text = new TextDecoder('utf-16be').decode(rawBytes.subarray(2, evenLen));
  } else {
    const slice = truncated ? trimIncompleteUtf8Tail(rawBytes) : rawBytes;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(slice);
    } catch {
      try {
        text = new TextDecoder('gb18030', { fatal: true }).decode(rawBytes);
        encoding = 'gb18030';
      } catch {
        text = new TextDecoder('utf-8', { fatal: false }).decode(slice);
      }
    }
  }

  // Strip UTF-8 BOM if present so JSON.parse and Markdown headings work cleanly.
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  text = text.replace(/\r\n?/g, '\n');

  const lineCount = text.length === 0 ? 0 : text.split('\n').length;

  return {
    status: 'ok',
    text,
    truncated,
    previewBytes: rawBytes.byteLength,
    totalBytes: Math.max(totalBytes, rawBytes.byteLength),
    encoding,
    lineCount,
  };
}

/** Parses total file size from an HTTP `Content-Range` header (e.g. `bytes 0-102400/5242880`). */
export function parseContentRangeTotal(header: string | null): number | null {
  if (!header) return null;
  const match = /\/(\d+)$/.exec(header.trim());
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

/** Reads at most `maxBytes + 1` bytes from a Fetch `Response` stream, cancelling the rest immediately. */
export async function readResponseCapped(
  response: Response,
  maxBytes: number,
  declaredSize: number,
): Promise<{ bytes: Uint8Array; truncated: boolean; totalBytes: number }> {
  const rangeTotal = parseContentRangeTotal(response.headers.get('content-range'));
  const contentLenRaw = response.headers.get('content-length');
  const contentLen = contentLenRaw ? Number(contentLenRaw) : Number.NaN;
  const knownTotal =
    rangeTotal ??
    (response.status === 200 && Number.isSafeInteger(contentLen) && contentLen >= 0
      ? contentLen
      : declaredSize > 0
        ? declaredSize
        : 0);

  if (!response.body) {
    const ab = await response.arrayBuffer();
    const full = new Uint8Array(ab);
    const overLimit = full.byteLength > maxBytes;
    const bytes = overLimit ? full.subarray(0, maxBytes) : full;
    const totalBytes = Math.max(knownTotal, full.byteLength);
    return { bytes, truncated: overLimit || (totalBytes > bytes.byteLength && response.status === 206), totalBytes };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let exceeded = false;
  const limit = maxBytes + 1;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (received + value.byteLength >= limit) {
        const remaining = maxBytes - received;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          received += remaining;
        }
        exceeded = true;
        await reader.cancel().catch(() => undefined);
        break;
      }

      chunks.push(value);
      received += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const totalBytes = Math.max(knownTotal, received);
  const truncated = exceeded || (response.status === 206 && totalBytes > received);
  return { bytes, truncated, totalBytes };
}
