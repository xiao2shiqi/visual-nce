import { resolvePath } from './resolvePath';

export interface WordEntry {
  word: string;
  phonetic?: string;
  pos?: string;
  meaning: string;
}

export interface IndexedSegment {
  id: string;
  startTime: number;
  endTime: number;
  resolvedImage: string;
  rawImage: string;
  video?: string;
  keyframes?: Array<{ at: number; image: string; resolvedImage: string }>;
  raw: any;
}

export interface LessonIndex {
  timed: IndexedSegment[];
  byId: Map<string, number>;
  /** 预计算每个时间点回溯后的默认图片，避免每帧 array.filter().reverse() */
  fallbackImages: string[];
  /** 预计算最近有动画片段的索引，-1 表示无 */
  latestClipIndex: number[];
  /** O(1) 单词释义索引（小写归一化） */
  wordMap: Map<string, WordEntry>;
  /** 供 SceneViewer 使用的稳定片段数组，避免模板每帧 .map() */
  viewerSegments: Array<{
    id: string;
    startTime: number;
    endTime: number;
    image: string;
  }>;
  defaultImage: string;
}

const normalizeWord = (w: string) =>
  w.toLowerCase().replace(/[’']/g, "'").replace(/^[^a-z]+|[^a-z]+$/g, '');

/**
 * 课程加载时一次性构建 O(log N) 时间轴索引与 O(1) 查词表，
 * 消除播放过程中每帧的数组拷贝与线性扫描。
 */
export function buildLessonIndex(lesson: any): LessonIndex {
  const rawSegments: any[] = Array.isArray(lesson?.segments) ? lesson.segments : [];
  const defaultImage = resolvePath(lesson?.image || '');
  const timed: IndexedSegment[] = [];
  const byId = new Map<string, number>();
  const wordMap = new Map<string, WordEntry>();
  const viewerSegments: LessonIndex['viewerSegments'] = [];

  for (let i = 0; i < rawSegments.length; i++) {
    const s = rawSegments[i];
    const resolvedImg = s.image ? resolvePath(s.image) : '';
    const keyframes = Array.isArray(s.keyframes) && s.keyframes.length
      ? s.keyframes.map((k: any) => ({
          at: k.at,
          image: k.image,
          resolvedImage: resolvePath(k.image),
        }))
      : undefined;

    if (s.startTime !== undefined && s.endTime !== undefined) {
      const idx = timed.length;
      byId.set(s.id, idx);
      timed.push({
        id: s.id,
        startTime: s.startTime,
        endTime: s.endTime,
        resolvedImage: resolvedImg,
        rawImage: s.image || '',
        video: s.video ? resolvePath(s.video) : undefined,
        keyframes,
        raw: s,
      });
    }

    viewerSegments.push({
      id: s.id,
      startTime: s.startTime,
      endTime: s.endTime,
      image: resolvedImg || defaultImage,
    });

    const words = s.analysis?.words;
    if (Array.isArray(words)) {
      for (const w of words) {
        if (!w?.word) continue;
        const key = normalizeWord(w.word);
        if (key && !wordMap.has(key)) {
          wordMap.set(key, {
            word: w.word,
            phonetic: w.phonetic,
            pos: w.pos,
            meaning: w.meaning || '',
          });
        }
      }
    }
  }

  const firstImage = timed[0]?.resolvedImage || defaultImage;
  const fallbackImages = new Array<string>(timed.length);
  const latestClipIndex = new Array<number>(timed.length);

  let lastImg = firstImage;
  let lastClip = -1;
  for (let i = 0; i < timed.length; i++) {
    const seg = timed[i]!;
    if (seg.resolvedImage) {
      lastImg = seg.resolvedImage;
      if (seg.video) {
        lastClip = i;
      } else {
        lastClip = -1;
      }
    }
    fallbackImages[i] = lastImg;
    latestClipIndex[i] = lastClip;
  }

  return {
    timed,
    byId,
    fallbackImages,
    latestClipIndex,
    wordMap,
    viewerSegments,
    defaultImage: firstImage,
  };
}

/**
 * 二分查找最后一个 startTime <= time 的片段索引，O(log N) 零分配。
 */
export function findLastStartedIndex(timed: IndexedSegment[], time: number): number {
  let lo = 0;
  let hi = timed.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (timed[mid]!.startTime <= time) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

/**
 * O(log N) 查找当前活跃片段 ID（行为与原逻辑完全一致）
 */
export function findActiveSegmentId(
  index: LessonIndex | null,
  time: number,
  playMode: string,
  lastClickedSegmentId: string | null
): string | null {
  if (!index || index.timed.length === 0) return null;
  const { timed } = index;
  const idx = findLastStartedIndex(timed, time);

  if (idx >= 0) {
    const seg = timed[idx]!;
    if (time <= seg.endTime) return seg.id;
  }

  const last = timed[timed.length - 1]!;
  if (time > last.endTime) {
    return last.id;
  }

  if ((playMode === 'single' || playMode === 'repeat') && lastClickedSegmentId) {
    return lastClickedSegmentId;
  }

  return null;
}

/**
 * O(log N) 计算当前应显示的图片 URL（含逐帧动画 keyframe）
 */
export function findCurrentImage(index: LessonIndex | null, time: number): string {
  if (!index) return '';
  const { timed, fallbackImages, defaultImage } = index;
  if (timed.length === 0) return defaultImage;

  const idx = findLastStartedIndex(timed, time);
  if (idx < 0) return defaultImage;

  const seg = timed[idx]!;
  const baseImg = (time <= seg.endTime && seg.resolvedImage)
    ? seg.resolvedImage
    : (fallbackImages[idx] || defaultImage);

  // 检查最近一个已开始的有图句子是否带 keyframes
  for (let i = idx; i >= 0; i--) {
    const s = timed[i]!;
    if (!s.resolvedImage) continue;
    if (s.keyframes && s.resolvedImage === baseImg) {
      const dt = time - s.startTime;
      for (let k = s.keyframes.length - 1; k >= 0; k--) {
        if (s.keyframes[k]!.at <= dt) {
          return s.keyframes[k]!.resolvedImage;
        }
      }
    }
    break;
  }

  return baseImg;
}

/**
 * O(log N) 计算当前动画视频片段
 */
export function findCurrentClip(
  index: LessonIndex | null,
  time: number
): { src: string; start: number } | null {
  if (!index || index.timed.length === 0) return null;
  const idx = findLastStartedIndex(index.timed, time);
  if (idx < 0) return null;
  const clipIdx = index.latestClipIndex[idx] ?? -1;
  if (clipIdx < 0) return null;
  const seg = index.timed[clipIdx]!;
  return seg.video ? { src: seg.video, start: seg.startTime } : null;
}

/**
 * O(1) 在本课分析词表与官方词汇表中查词
 */
export function lookupWordInLesson(
  index: LessonIndex | null,
  vocabWords: WordEntry[],
  rawToken: string
): WordEntry | null {
  const key = normalizeWord(rawToken);
  if (!key) return null;

  // 1. 优先查官方教材词表（含音标）
  for (const w of vocabWords) {
    if (normalizeWord(w.word) === key) return w;
  }
  // 2. 查当前课文逐句解析词表
  const direct = index?.wordMap.get(key);
  if (direct) return direct;

  // 3. 简单词形还原尝试（复数/过去式/进行时）
  const stems = [
    key.endsWith('ies') ? key.slice(0, -3) + 'y' : '',
    key.endsWith('es') ? key.slice(0, -2) : '',
    key.endsWith('s') ? key.slice(0, -1) : '',
    key.endsWith('ed') ? key.slice(0, -2) : '',
    key.endsWith('d') ? key.slice(0, -1) : '',
    key.endsWith('ing') ? key.slice(0, -3) : '',
    key.endsWith('ing') ? key.slice(0, -3) + 'e' : '',
  ].filter(Boolean);

  for (const stem of stems) {
    for (const w of vocabWords) {
      if (normalizeWord(w.word) === stem) return w;
    }
    const hit = index?.wordMap.get(stem);
    if (hit) return hit;
  }

  return null;
}
