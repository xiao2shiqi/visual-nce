/**
 * 媒体资源（/audio/* 与 /images/*）托管在 Cloudflare R2（binding: MEDIA）。
 *
 * - /images/*：优先命中 Cloudflare Edge Cache，未命中时从 R2 读取并写入边缘缓存。
 * - /audio/*：利用 R2 原生 Range 分段读取与流式响应，支持浏览器进度条跳转与快进快退。
 * - 若 R2 中未找到对象，回退到静态资源层（env.ASSETS），确保平滑过渡。
 */

interface Env {
  ASSETS: Fetcher;
  MEDIA: R2Bucket;
}

const CACHE_CONTROL = 'public, max-age=31536000, immutable';

const CONTENT_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.lrc': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};

const guessContentType = (key: string): string => {
  const dot = key.lastIndexOf('.');
  if (dot === -1) return 'application/octet-stream';
  return CONTENT_TYPES[key.slice(dot).toLowerCase()] ?? 'application/octet-stream';
};

const isMediaPath = (pathname: string): boolean =>
  pathname.startsWith('/audio/') || pathname.startsWith('/images/');

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (!isMediaPath(url.pathname)) {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    let key: string;
    try {
      key = decodeURIComponent(url.pathname.slice(1));
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    const isHead = request.method === 'HEAD';
    const rangeHeader = request.headers.get('Range');

    if (isHead) {
      const head = await env.MEDIA.head(key);
      if (!head) return env.ASSETS.fetch(request);

      const headers = new Headers();
      head.writeHttpMetadata(headers);
      if (!headers.has('Content-Type')) headers.set('Content-Type', guessContentType(key));
      headers.set('ETag', head.httpEtag);
      headers.set('Accept-Ranges', 'bytes');
      headers.set('Content-Length', String(head.size));
      headers.set('Cache-Control', CACHE_CONTROL);
      return new Response(null, { status: 200, headers });
    }

    // 非 Range 请求走 Cloudflare 边缘缓存，大幅减少 R2 读取次数
    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: 'GET' });
    if (!rangeHeader) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      const object = await env.MEDIA.get(key);
      if (!object) return env.ASSETS.fetch(request);

      const headers = new Headers();
      object.writeHttpMetadata(headers);
      if (!headers.has('Content-Type')) headers.set('Content-Type', guessContentType(key));
      headers.set('ETag', object.httpEtag);
      headers.set('Accept-Ranges', 'bytes');
      headers.set('Content-Length', String(object.size));
      headers.set('Cache-Control', CACHE_CONTROL);

      const response = new Response(object.body, { status: 200, headers });
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    }

    // Range 分段请求直接由 R2 原生切片流式返回
    const object = await env.MEDIA.get(key, { range: request.headers });
    if (!object) return env.ASSETS.fetch(request);

    let start = 0;
    let end = object.size - 1;
    if (object.range) {
      if ('suffix' in object.range && object.range.suffix !== undefined) {
        start = Math.max(0, object.size - object.range.suffix);
        end = object.size - 1;
      } else if ('offset' in object.range && object.range.offset !== undefined) {
        start = object.range.offset;
        end =
          object.range.length !== undefined
            ? Math.min(object.size - 1, start + object.range.length - 1)
            : object.size - 1;
      }
    }

    if (start < 0 || start >= object.size || end < start) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${object.size}` },
      });
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    if (!headers.has('Content-Type')) headers.set('Content-Type', guessContentType(key));
    headers.set('ETag', object.httpEtag);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Range', `bytes ${start}-${end}/${object.size}`);
    headers.set('Content-Length', String(end - start + 1));
    headers.set('Cache-Control', CACHE_CONTROL);

    return new Response(object.body, { status: 206, headers });
  },
};
