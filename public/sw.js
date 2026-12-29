const SHELL_CACHE = 'vnce-shell-v1';
const MEDIA_CACHE = 'vnce-media-v1';

const SHELL_PRECACHE = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_PRECACHE).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== MEDIA_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

/**
 * 为 iOS Safari 合成标准 206 Partial Content Range 响应。
 * iOS Safari 播放本地缓存音频时仍会发 `Range: bytes=0-1` 或分段请求，
 * 必须正确返回 206 + Content-Range 才能离线秒播。
 */
async function buildRangeResponse(request, fullResponse) {
  const rangeHeader = request.headers.get('Range');
  if (!rangeHeader) return fullResponse;

  const buf = await fullResponse.arrayBuffer();
  const total = buf.byteLength;
  const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
  if (!match) return new Response(buf, { status: 200, headers: fullResponse.headers });

  let start = match[1] ? parseInt(match[1], 10) : 0;
  let end = match[2] ? parseInt(match[2], 10) : total - 1;
  if (Number.isNaN(start)) start = 0;
  if (Number.isNaN(end) || end >= total) end = total - 1;

  if (start < 0 || start >= total || end < start) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  const sliced = buf.slice(start, end + 1);
  const headers = new Headers(fullResponse.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(sliced.byteLength));
  headers.set('Accept-Ranges', 'bytes');

  return new Response(sliced, {
    status: 206,
    statusText: 'Partial Content',
    headers,
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const { pathname } = url;

  // 1. 音频：优先命中本地完整缓存并按需切片返回 206（iOS 离线秒播）
  if (pathname.startsWith('/audio/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(MEDIA_CACHE);
        const cacheKey = new Request(url.href, { method: 'GET' });
        const cached = await cache.match(cacheKey);
        if (cached) {
          return buildRangeResponse(request, cached);
        }
        return fetch(request);
      })()
    );
    return;
  }

  // 2. 插画图片：Cache-First，未命中回源并后台写入缓存
  if (pathname.startsWith('/images/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(MEDIA_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok && response.status === 200) {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })()
    );
    return;
  }

  // 3. Vite 哈希静态资源（JS/CSS/JSON chunk）：不可变 Cache-First
  if (pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok && response.status === 200) {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })()
    );
    return;
  }

  // 4. HTML 导航：Stale-While-Revalidate，确保离线也能秒开
  if (request.mode === 'navigate' || pathname === '/' || pathname === '/index.html') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match('/index.html');
        const networkPromise = fetch(request)
          .then((res) => {
            if (res && res.ok && res.status === 200) {
              cache.put('/index.html', res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const net = await networkPromise;
        return net || new Response('Offline', { status: 503 });
      })()
    );
  }
});

// 支持页面发送消息预缓存单课媒体（音频 + 插画）
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'CACHE_LESSON_MEDIA') return;
  const urls = Array.isArray(data.urls) ? data.urls : [];
  const port = event.ports && event.ports[0];

  event.waitUntil(
    (async () => {
      const cache = await caches.open(MEDIA_CACHE);
      let cachedCount = 0;
      for (const rawUrl of urls) {
        try {
          const req = new Request(new URL(rawUrl, self.location.origin).href, { method: 'GET' });
          const exists = await cache.match(req);
          if (exists) {
            cachedCount++;
            continue;
          }
          const res = await fetch(req);
          if (res && res.ok && res.status === 200) {
            await cache.put(req, res);
            cachedCount++;
          }
        } catch {
          // 单个资源失败不中断整体缓存
        }
      }
      if (port) {
        port.postMessage({ ok: true, cachedCount, total: urls.length });
      }
    })()
  );
});
