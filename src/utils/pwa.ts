/**
 * PWA 注册、离线单课缓存与动态 iOS theme-color 同步
 */

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  // 延迟到首屏 load 之后注册，绝不抢占首屏主线程
  const register = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  };
  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}

/**
 * 判断当前是否运行在 iOS "添加到主屏幕" Standalone PWA 或移动端窄屏环境
 */
export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true
  );
}

/**
 * 同步更新 <meta name="theme-color">，让 iOS 顶部状态栏/灵动岛区域与页面主题无缝融合
 */
export function syncThemeColorMeta(): void {
  if (typeof document === 'undefined') return;
  const attr = document.documentElement.getAttribute('data-theme');
  const isDark =
    attr === 'dark' ||
    (attr !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const color = isDark ? '#17171a' : '#f5f5f7';

  let meta = document.querySelector('meta[name="theme-color"]:not([media])') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = color;
}

/**
 * 检查某课音频是否已写入离线缓存
 */
export async function isLessonCachedOffline(audioUrl: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window) || !audioUrl) return false;
  try {
    const cache = await caches.open('vnce-media-v1');
    const abs = new URL(audioUrl, window.location.origin).href;
    const match = await cache.match(new Request(abs, { method: 'GET' }));
    return !!match;
  } catch {
    return false;
  }
}

/**
 * 将单课的音频 + 全部插画写入 Service Worker 离线缓存（供地铁/无网秒开）
 */
export async function cacheLessonMediaOffline(urls: string[]): Promise<boolean> {
  if (typeof window === 'undefined' || !urls.length) return false;
  const uniqueUrls = Array.from(new Set(urls.filter(Boolean)));

  // 优先走 SW 后台线程，不阻塞主线程
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    return new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const timeout = window.setTimeout(() => resolve(false), 30000);
      channel.port1.onmessage = (e) => {
        clearTimeout(timeout);
        resolve(!!e.data?.ok);
      };
      navigator.serviceWorker.controller!.postMessage(
        { type: 'CACHE_LESSON_MEDIA', urls: uniqueUrls },
        [channel.port2]
      );
    });
  }

  // SW 尚未接管首次访问时，直接用 Cache API 写入
  if ('caches' in window) {
    try {
      const cache = await caches.open('vnce-media-v1');
      await Promise.all(
        uniqueUrls.map(async (u) => {
          const req = new Request(new URL(u, window.location.origin).href, { method: 'GET' });
          if (await cache.match(req)) return;
          const res = await fetch(req);
          if (res.ok && res.status === 200) {
            await cache.put(req, res);
          }
        })
      );
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
