import { defineMainPlugin } from '@acidify/cecilia-plugin-sdk/main';
import { peerKey } from '@acidify/cecilia-plugin-sdk/model';

import { createHash } from 'node:crypto';

import { decodePreviewBytes, readResponseCapped } from './decoder.ts';
import type { PreviewRequest, PreviewResult } from './shared.ts';

const minPreviewBytes = 4 * 1024;
const maxPreviewBytes = 512 * 1024;
const cacheTtlMs = 24 * 60 * 60 * 1000;
const fetchTimeoutMs = 15_000;

export function clampMaxBytes(raw: number): number {
  if (!Number.isFinite(raw)) return 100 * 1024;
  return Math.min(maxPreviewBytes, Math.max(minPreviewBytes, Math.floor(raw)));
}

export function buildCacheKey(req: PreviewRequest, maxBytes: number): string {
  // Cecilia's managed cache enforces a 128-character key limit, while C2C fileId + hash can exceed 128 chars.
  const raw = `v1:${peerKey(req.peer)}:${req.fileId}:${req.hash ?? ''}:${maxBytes}`;
  return `v1:${createHash('sha256').update(raw).digest('hex')}`;
}

function isHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export default defineMainPlugin({
  activate(ctx) {
    const inFlight = new Map<string, Promise<PreviewResult>>();

    ctx.rpc.handle<PreviewRequest, PreviewResult>('preview', async (input, signal) => {
      if (!input?.fileId || !input?.peer?.scene || !Number.isSafeInteger(input.peer.uin)) {
        return { status: 'unavailable', reason: '缺少有效的文件标识' };
      }

      const maxBytes = clampMaxBytes(input.maxBytes);
      const cacheKey = buildCacheKey(input, maxBytes);

      const cached = await ctx.cache.get<PreviewResult>(cacheKey, 'previews').catch((error) => {
        ctx.logger.warn('Failed to read preview cache', error);
        return undefined;
      });
      if (cached && (cached.status === 'ok' || cached.status === 'binary')) {
        return cached;
      }

      let task = inFlight.get(cacheKey);
      if (!task) {
        task = (async (): Promise<PreviewResult> => {
          const timeoutSignal = AbortSignal.timeout(fetchTimeoutMs);
          let url: string | null;
          try {
            url = await ctx.media.resolveUrl(
              {
                type: 'file',
                fileId: input.fileId,
                name: input.name,
                size: input.size,
                hash: input.hash,
              },
              {
                peer: input.peer,
                outgoing: input.outgoing,
                signal: timeoutSignal,
              },
            );
          } catch (error) {
            const msg = error instanceof Error && error.message ? error.message : '无法解析文件下载链接';
            return { status: 'unavailable', reason: msg };
          }

          if (!url || !isHttpUrl(url)) {
            return { status: 'unavailable', reason: '文件链接无效或已过期' };
          }

          let response: Response;
          try {
            response = await ctx.net.fetch(url, {
              signal: timeoutSignal,
              headers: {
                'user-agent': ctx.userAgent,
                range: `bytes=0-${maxBytes}`,
              },
            });
          } catch (error) {
            ctx.logger.warn(`Failed to fetch preview for ${input.name}`, error);
            return { status: 'unavailable', reason: '拉取文件内容失败' };
          }

          // Some QQ CDN nodes reject Range requests with 416 on empty files or 403/400; retry without Range once.
          if (response.status === 416 && input.size === 0) {
            const emptyResult: PreviewResult = {
              status: 'ok',
              text: '',
              truncated: false,
              previewBytes: 0,
              totalBytes: 0,
              encoding: 'utf-8',
              lineCount: 0,
            };
            await ctx.cache.set(cacheKey, emptyResult, { category: 'previews', ttlMs: cacheTtlMs }).catch((error) => {
              ctx.logger.warn('Failed to write empty preview cache', error);
            });
            return emptyResult;
          }

          if (!response.ok && response.status !== 206) {
            if (response.status === 401 || response.status === 403) {
              return { status: 'unavailable', reason: '该文件需要额外鉴权，暂不支持内联预览' };
            }
            if (response.status === 404 || response.status === 410) {
              return { status: 'unavailable', reason: '文件已过期或不存在' };
            }
            return { status: 'unavailable', reason: `拉取失败 (HTTP ${response.status})` };
          }

          let result: PreviewResult;
          try {
            const { bytes, truncated, totalBytes } = await readResponseCapped(response, maxBytes, input.size);
            result = decodePreviewBytes(bytes, truncated, totalBytes);
          } catch (error) {
            ctx.logger.warn(`Failed to read preview stream for ${input.name}`, error);
            return { status: 'unavailable', reason: '读取文件内容失败' };
          }

          if (result.status === 'ok' || result.status === 'binary') {
            await ctx.cache.set(cacheKey, result, { category: 'previews', ttlMs: cacheTtlMs }).catch((error) => {
              ctx.logger.warn('Failed to write preview cache', error);
            });
          }
          return result;
        })()
          .catch((error): PreviewResult => {
            ctx.logger.warn(`Unexpected preview error for ${input.name}`, error);
            return { status: 'unavailable', reason: '预览加载失败' };
          })
          .finally(() => {
            inFlight.delete(cacheKey);
          });

        inFlight.set(cacheKey, task);
      }

      return await raceAbort(task, signal);
    });
  },
});
