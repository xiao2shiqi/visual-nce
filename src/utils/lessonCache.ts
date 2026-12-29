import { buildLessonIndex, type LessonIndex } from './segmentIndex';
import { resolvePath } from './resolvePath';

const lessonModules = import.meta.glob('../data/lessons/*.json');

export interface CachedLesson {
  data: any;
  index: LessonIndex;
}

const MAX_CACHE_ENTRIES = 24;
const lessonMemoryCache = new Map<string, CachedLesson>();
const inflightLoads = new Map<string, Promise<CachedLesson | null>>();

function touchCache(id: string, entry: CachedLesson) {
  if (lessonMemoryCache.has(id)) {
    lessonMemoryCache.delete(id);
  }
  lessonMemoryCache.set(id, entry);
  if (lessonMemoryCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = lessonMemoryCache.keys().next().value;
    if (oldestKey) lessonMemoryCache.delete(oldestKey);
  }
}

/**
 * 同步读取内存缓存，命中时 0ms 瞬时返回，避免等待微任务与加载闪烁。
 */
export function getCachedLessonSync(id: string): CachedLesson | null {
  const hit = lessonMemoryCache.get(id);
  if (hit) {
    touchCache(id, hit);
    return hit;
  }
  return null;
}

/**
 * 加载课程 JSON 并构建 O(log N) 索引，结果常驻内存 LRU 缓存。
 */
export async function loadLessonCached(id: string): Promise<CachedLesson | null> {
  const syncHit = getCachedLessonSync(id);
  if (syncHit) return syncHit;

  const existing = inflightLoads.get(id);
  if (existing) return existing;

  const loader = lessonModules[`../data/lessons/${id}.json`];
  if (!loader) return null;

  const promise = (async (): Promise<CachedLesson | null> => {
    try {
      const mod = (await loader()) as any;
      const data = mod.default ?? mod;
      const entry: CachedLesson = {
        data,
        index: buildLessonIndex(data),
      };
      touchCache(id, entry);
      return entry;
    } catch (err) {
      console.error(`Failed to load lesson data for ${id}:`, err);
      return null;
    } finally {
      inflightLoads.delete(id);
    }
  })();

  inflightLoads.set(id, promise);
  return promise;
}

/**
 * 静默预热指定课程（用于卡片悬停/触摸、相邻课预取）。
 */
export function prefetchLesson(id: string, preloadHeroImage = true): void {
  if (!id || lessonMemoryCache.has(id) || inflightLoads.has(id)) return;
  loadLessonCached(id).then((entry) => {
    if (!entry || !preloadHeroImage) return;
    const hero = entry.index.defaultImage || resolvePath(entry.data?.image || '');
    if (hero) {
      const img = new Image();
      img.decoding = 'async';
      img.src = hero;
    }
  });
}

/**
 * 预解码图片，确保切图时 GPU 纹理已就绪，0 闪烁 0 掉帧。
 */
const decodedImages = new Set<string>();
export async function decodeImageUrl(url: string): Promise<void> {
  if (!url || decodedImages.has(url)) return;
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (typeof img.decode === 'function') {
      await img.decode();
    }
    decodedImages.add(url);
  } catch {
    // 忽略解码错误，回退浏览器默认行为
  }
}
