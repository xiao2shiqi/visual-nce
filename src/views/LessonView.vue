<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted, shallowRef, defineAsyncComponent } from 'vue';
import LessonHeader from '../components/LessonHeader.vue';
import SceneViewer from '../components/SceneViewer.vue';
import DialogueScript from '../components/DialogueScript.vue';
import VocabList from '../components/VocabList.vue';
import LearningPath from '../components/LearningPath.vue';
import MobilePlayerDock from '../components/MobilePlayerDock.vue';
import WordLookupSheet from '../components/WordLookupSheet.vue';
import curriculum from '../data/curriculum.json';
import { resolvePath } from '../utils/resolvePath';
import {
  findActiveSegmentId,
  findCurrentImage,
  findCurrentClip,
  lookupWordInLesson,
  type LessonIndex,
  type WordEntry,
} from '../utils/segmentIndex';
import {
  loadLessonCached,
  getCachedLessonSync,
  prefetchLesson,
  decodeImageUrl,
} from '../utils/lessonCache';
import {
  unlockIOSAudio,
  startSilenceKeepAlive,
  stopSilenceKeepAlive,
  updateMediaSessionMetadata,
  bindMediaSessionHandlers,
  clearMediaSessionHandlers,
  updateMediaSessionPlaybackState,
} from '../utils/iosAudio';
import { isLessonCachedOffline, cacheLessonMediaOffline } from '../utils/pwa';

const DonationModal = defineAsyncComponent(() => import('../components/DonationModal.vue'));
const GrammarMap = defineAsyncComponent(() => import('../components/GrammarMap.vue'));
const ShortcutHelp = defineAsyncComponent(() => import('../components/ShortcutHelp.vue'));

/**
 * @author xiaobin
 */
const props = defineProps<{
  lesson: any;
}>();

const emit = defineEmits(['back', 'select-course']);
const sceneViewerRef = ref<any>(null);
const scriptRef = ref<any>(null);

// 完整学习闭环（语法预习 + 学习动线）：NCE1、NCE2 全量开放（NCE3/4 暂无配套语法预习数据）
const hasFullLoop = (id: string) => id.startsWith('nce1-') || id.startsWith('nce2-');

// 学习动线的引用与完成状态
const grammarMapRef = ref<any>(null);
const completed = ref(false);
const donationModalRef = ref<any>(null);

const STORAGE_KEYS = {
  PLAYBACK_RATE: 'vnce_playback_rate',
  PLAY_MODE: 'vnce_play_mode',
  SHOW_TRANSLATION: 'vnce_show_translation',
  BLIND_MODE: 'vnce_blind_mode',
  LAST_LESSON: 'vnce_last_lesson',
  COMPLETED: 'vnce_completed'
};

// 旧版本另存了一份「已消化」（回译全对自动打勾），现已合并到同一份完成表
const LEGACY_DIGESTED_KEY = 'nce-digested-lessons';

type StudyTab = 'vocab' | 'grammar' | 'script';
const activeTab = ref<StudyTab>('vocab');
const vocabCount = ref(0);
const vocabWords = shallowRef<WordEntry[]>([]);

// 移动端内嵌查词抽屉状态
const lookupSheetVisible = ref(false);
const lookupWord = ref('');
const lookupEntry = shallowRef<WordEntry | null>(null);

// 本课离线缓存状态
const offlineCached = ref(false);
const cachingOffline = ref(false);

const onVocabLoaded = (count: number, words?: WordEntry[]) => {
  vocabCount.value = count;
  vocabWords.value = words || [];
  if (count > 0) {
    activeTab.value = 'vocab';
  } else if (activeTab.value === 'vocab') {
    activeTab.value = 'script';
  }
};

const readCompleted = (): Set<string> => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(STORAGE_KEYS.COMPLETED) || '[]'));
  } catch {
    return new Set<string>();
  }
};

try {
  const legacy = localStorage.getItem(LEGACY_DIGESTED_KEY);
  if (legacy) {
    const set = readCompleted();
    for (const id of JSON.parse(legacy) as string[]) set.add(id);
    localStorage.setItem(STORAGE_KEYS.COMPLETED, JSON.stringify([...set]));
    localStorage.removeItem(LEGACY_DIGESTED_KEY);
  }
} catch { /* 迁移失败则忽略，旧标记丢失不影响使用 */ }

const loadCompleted = (id: string) => {
  completed.value = readCompleted().has(id);
};

const currentTime = ref(0);
const isPlaying = ref(false);
const playbackRate = ref(Number(localStorage.getItem(STORAGE_KEYS.PLAYBACK_RATE)) || 1.0);
const playbackRates = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
const playMode = ref((localStorage.getItem(STORAGE_KEYS.PLAY_MODE) as any) || 'continuous');
const showTranslation = ref(localStorage.getItem(STORAGE_KEYS.SHOW_TRANSLATION) === 'true');
const blindMode = ref(localStorage.getItem(STORAGE_KEYS.BLIND_MODE) === 'true');

// 持久化用户设置
watch(playbackRate, (val) => localStorage.setItem(STORAGE_KEYS.PLAYBACK_RATE, val.toString()));
watch(playMode, (val) => localStorage.setItem(STORAGE_KEYS.PLAY_MODE, val));
watch(showTranslation, (val) => localStorage.setItem(STORAGE_KEYS.SHOW_TRANSLATION, val.toString()));
watch(blindMode, (val) => localStorage.setItem(STORAGE_KEYS.BLIND_MODE, val.toString()));

// ---- 学习进度记忆（首页"继续学习"的数据源）----
let lastProgressSave = 0;
const saveProgress = (time: number) => {
  if (!lessonData.value?.id || time < 3) return;
  localStorage.setItem(STORAGE_KEYS.LAST_LESSON, JSON.stringify({
    id: lessonData.value.id,
    time: Math.floor(time),
    updatedAt: Date.now()
  }));
};

// ---- 课程完成：由学习者在学习动线末尾手动标记，系统只记账、不判定掌握程度 ----
const showCompletionCard = ref(false);
const showWechatQr = ref(false);

const toggleCompleted = () => {
  const id = lessonData.value?.id;
  if (!id) return;
  const set = readCompleted();
  const next = !set.has(id);
  if (next) set.add(id);
  else set.delete(id);
  completed.value = next;
  showCompletionCard.value = next;
  try {
    localStorage.setItem(STORAGE_KEYS.COMPLETED, JSON.stringify([...set]));
  } catch { /* 存储异常时静默跳过 */ }
};

// ---- 跟读模式：每句播完自动停顿一个句长，再续播（含 iOS Web Audio 保活） ----
let shadowTimer: number | null = null;
let shadowLastSegId: string | null = null;

const clearShadowTimer = () => {
  if (shadowTimer !== null) {
    clearTimeout(shadowTimer);
    shadowTimer = null;
  }
  stopSilenceKeepAlive();
};

const handleShadowing = (time: number) => {
  const index = lessonIndex.value;
  if (!index) return;
  const curId = findActiveSegmentId(index, time, 'continuous', null);
  const audioPlayer = sceneViewerRef.value?.audioPlayerRef;
  const audioEl = audioPlayer?.innerAudio;

  // 刚离开上一句（播完或跨句）且没有等待中的停顿 → 暂停，留出跟读时间
  if (shadowLastSegId && curId !== shadowLastSegId && shadowTimer === null && audioEl && !audioEl.paused) {
    const prevIdx = index.byId.get(shadowLastSegId);
    const prev = prevIdx !== undefined ? index.timed[prevIdx] : undefined;
    if (prev) {
      startSilenceKeepAlive();
      audioPlayer.pause();
      // 停顿时长 = 原句时长（随倍速换算），最少 1.5 秒
      const gapMs = Math.max(1.5, (prev.endTime - prev.startTime) / playbackRate.value) * 1000;
      shadowTimer = window.setTimeout(() => {
        shadowTimer = null;
        stopSilenceKeepAlive();
        if (playMode.value === 'shadowing') {
          audioEl.play().catch(() => {});
        }
      }, gapMs);
    }
  }
  shadowLastSegId = curId ?? shadowLastSegId;
};

// 响应式加载课程数据（支持内存同步命中，切课 0ms 零等待）
const initialCached = props.lesson?.id ? getCachedLessonSync(props.lesson.id) : null;
const lessonData = shallowRef<any>(initialCached?.data ?? null);
const lessonIndex = shallowRef<LessonIndex | null>(initialCached?.index ?? null);

// ==========================================
// 性能优化：按需滑动窗口预加载 + 网络感知 + 空闲调度 + 中止控制
// ==========================================

// 1. 网络感知（实验性 API 防御性检测，不支持时静默回退）
const isSaveDataOrSlowNetwork = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
  if (!conn) return false;
  if (conn.saveData === true) return true;
  const effectiveType = conn.effectiveType;
  if (effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g') return true;
  return false;
};

// 2. 空闲调度（requestIdleCallback + Safari/老浏览器 setTimeout 兜底）
const runWhenIdle = (cb: () => void, timeout = 2000): number => {
  const win = typeof window !== 'undefined' ? (window as any) : null;
  if (win && typeof win.requestIdleCallback === 'function') {
    return win.requestIdleCallback(cb, { timeout });
  }
  return setTimeout(cb, Math.min(timeout, 300)) as unknown as number;
};

const cancelIdle = (id: number) => {
  const win = typeof window !== 'undefined' ? (window as any) : null;
  if (win && typeof win.cancelIdleCallback === 'function') {
    win.cancelIdleCallback(id);
  } else {
    clearTimeout(id);
  }
};

// 3. 预加载状态管理与取消机制
let preloadGeneration = 0;
let idleCallbackId: number | null = null;
let preloadAbortController: AbortController | null = null;
const prefetchedUrls = new Set<string>();
const PRELOAD_WINDOW_SIZE = 2; // 预取后续 1~2 张不重复插图

const cancelCurrentPreload = () => {
  preloadGeneration++;
  if (idleCallbackId !== null) {
    cancelIdle(idleCallbackId);
    idleCallbackId = null;
  }
  if (preloadAbortController) {
    preloadAbortController.abort();
    preloadAbortController = null;
  }
  prefetchedUrls.clear();
};

const prefetchImage = async (url: string, signal: AbortSignal): Promise<void> => {
  if (prefetchedUrls.has(url) || signal.aborted) return;
  prefetchedUrls.add(url);

  try {
    const response = await fetch(url, { signal, priority: 'low' as any });
    if (response.ok && !signal.aborted) {
      await decodeImageUrl(url);
    } else {
      prefetchedUrls.delete(url);
    }
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      prefetchedUrls.delete(url);
    }
  }
};

const isKeyframeUrl = (url: string) =>
  !!lessonData.value?.segments?.some((s: any) => s.keyframes?.some((k: any) => resolvePath(k.image) === url));

// 4. 滑动窗口计算：基于当前播放句，向后查找后续 1~2 张未缓存插图
const preloadUpcomingImages = async () => {
  if (!lessonData.value || !lessonData.value.segments) return;
  if (isSaveDataOrSlowNetwork()) return;

  const currentGen = preloadGeneration;
  const signal = preloadAbortController?.signal;
  if (!signal || signal.aborted) return;

  const segments = lessonData.value.segments;
  const curId = activeSegmentId.value;
  let curIdx = segments.findIndex((s: any) => s.id === curId);
  if (curIdx === -1) {
    curIdx = segments.findIndex((s: any) => s.startTime !== undefined && currentTime.value <= s.endTime);
    if (curIdx === -1) curIdx = 0;
  }

  const curImgUrl = currentImage.value;
  const targetsToFetch: string[] = [];

  for (let i = curIdx; i < segments.length; i++) {
    for (const k of segments[i]?.keyframes ?? []) {
      const url = resolvePath(k.image);
      if (url && url !== curImgUrl && !prefetchedUrls.has(url) && !targetsToFetch.includes(url)) targetsToFetch.unshift(url);
    }
    if (i === curIdx) continue;
    const rawImg = segments[i]?.image;
    if (!rawImg) continue;
    const resolved = resolvePath(rawImg);
    if (!resolved || resolved === curImgUrl) continue;
    if (prefetchedUrls.has(resolved)) continue;
    if (!targetsToFetch.includes(resolved)) {
      targetsToFetch.push(resolved);
      if (targetsToFetch.filter((u) => !isKeyframeUrl(u)).length >= PRELOAD_WINDOW_SIZE) break;
    }
  }

  if (targetsToFetch.length === 0) return;

  for (const url of targetsToFetch) {
    if (currentGen !== preloadGeneration || signal.aborted) return;
    await prefetchImage(url, signal);
  }
};

// 5. 空闲时机调度（防抖避免频繁触发）
const scheduleIdlePreload = (delay = 1500) => {
  if (isSaveDataOrSlowNetwork()) return;

  if (idleCallbackId !== null) {
    cancelIdle(idleCallbackId);
    idleCallbackId = null;
  }

  const currentGen = preloadGeneration;
  idleCallbackId = runWhenIdle(() => {
    idleCallbackId = null;
    if (currentGen !== preloadGeneration) return;
    preloadUpcomingImages();
  }, delay);
};

// 收集当前课程的全部媒体 URL，用于离线一键缓存
const collectLessonMediaUrls = (data: any): string[] => {
  if (!data) return [];
  const urls: string[] = [];
  if (data.audio) urls.push(resolvePath(data.audio));
  if (data.image) urls.push(resolvePath(data.image));
  for (const s of data.segments || []) {
    if (s.image) urls.push(resolvePath(s.image));
    if (Array.isArray(s.keyframes)) {
      for (const k of s.keyframes) {
        if (k.image) urls.push(resolvePath(k.image));
      }
    }
  }
  return Array.from(new Set(urls.filter(Boolean)));
};

const handleCacheOffline = async () => {
  if (!lessonData.value || cachingOffline.value) return;
  cachingOffline.value = true;
  try {
    const ok = await cacheLessonMediaOffline(collectLessonMediaUrls(lessonData.value));
    if (ok) {
      offlineCached.value = true;
      showToast('已离线缓存本课（无网也可秒开）');
    } else {
      showToast('缓存未完成，请检查网络');
    }
  } finally {
    cachingOffline.value = false;
  }
};

const loadLessonData = async (id: string) => {
  // 切课时立即中止上一课正在进行的预加载网络请求和定时器
  cancelCurrentPreload();
  preloadAbortController = new AbortController();
  const currentGen = preloadGeneration;

  try {
    // 优先同步命中内存 LRU 缓存，实现切课 <1ms 零闪烁
    const cached = getCachedLessonSync(id) ?? (await loadLessonCached(id));
    if (!cached || currentGen !== preloadGeneration) return;

    lessonData.value = cached.data;
    lessonIndex.value = cached.index;
    loadCompleted(cached.data.id);

    // 重置状态
    currentTime.value = 0;
    isPlaying.value = false;
    singlePlayStartTime.value = null;
    singlePlayEndTime.value = null;
    lookupSheetVisible.value = false;
    stopMonitoring();
    clearShadowTimer();
    shadowLastSegId = null;
    lastProgressSave = 0;
    showCompletionCard.value = false;
    showWechatQr.value = false;

    // 同步 iOS 锁屏 / 灵动岛 Media Session 信息
    updateMediaSessionMetadata(
      cached.data.title,
      'New Concept English',
      cached.index.defaultImage
    );

    // 检查是否已在本地 SW 离线缓存中
    offlineCached.value = false;
    if (cached.data.audio) {
      isLessonCachedOffline(resolvePath(cached.data.audio)).then((hit) => {
        if (currentGen === preloadGeneration) offlineCached.value = hit;
      });
    }

    // 空闲时静默预热相邻课程（下一课 + 上一课），实现切课 0ms 瞬时响应
    runWhenIdle(() => {
      if (currentGen !== preloadGeneration) return;
      const nav = navigation.value;
      if (nav.next?.id) prefetchLesson(nav.next.id, true);
      if (nav.prev?.id) prefetchLesson(nav.prev.id, false);
    }, 1200);

    // 首屏只渲染当前主图/首句图，后续图片空闲预取
    nextTick(() => {
      const audioEl = sceneViewerRef.value?.audioPlayerRef?.innerAudio;
      if (audioEl && !isSaveDataOrSlowNetwork()) {
        if (audioEl.readyState >= 4) {
          scheduleIdlePreload(600);
        } else {
          audioEl.addEventListener('canplaythrough', () => {
            if (currentGen === preloadGeneration) {
              scheduleIdlePreload(600);
            }
          }, { once: true });
          scheduleIdlePreload(2500);
        }
      } else {
        scheduleIdlePreload(1500);
      }
    });

    // 续播：如果这就是上次学习的课，把音频定位到上次的位置（不自动播放）
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.LAST_LESSON) || 'null');
      if (saved?.id === id && saved.time > 5) {
        nextTick(() => {
          const audioEl = sceneViewerRef.value?.audioPlayerRef?.innerAudio;
          if (!audioEl) return;
          const seek = () => {
            if (saved.time < (audioEl.duration || Infinity) - 3) {
              audioEl.currentTime = saved.time;
              currentTime.value = saved.time;
            }
          };
          if (audioEl.readyState > 0) seek();
          else audioEl.addEventListener('loadedmetadata', seek, { once: true });
        });
      }
    } catch { /* 记录损坏则忽略 */ }
  } catch (err) {
    console.error(`Failed to load lesson data for ${id}:`, err);
  }
};

watch(() => props.lesson?.id, (newId) => {
  if (newId) loadLessonData(newId);
});

// Track the last clicked segment for single/repeat mode highlight persistence
const lastClickedSegmentId = ref<string | null>(null);

// O(log N) 零分配计算当前活跃片段 ID
const activeSegmentId = computed(() =>
  findActiveSegmentId(lessonIndex.value, currentTime.value, playMode.value, lastClickedSegmentId.value)
);

// O(log N) 零分配计算当前场景图片（含逐帧 keyframe）
const currentImage = computed(() =>
  findCurrentImage(lessonIndex.value, currentTime.value)
);

// O(log N) 零分配计算当前动画视频片段
const currentClip = computed(() =>
  findCurrentClip(lessonIndex.value, currentTime.value)
);

// 稳定的进度百分比与 SceneViewer 片段数组（消除模板内联 .map() 分配）
const segmentProgressPercent = computed(() => {
  const index = lessonIndex.value;
  if (!index || !index.timed.length) return 0;
  const activeId = activeSegmentId.value;
  if (!activeId) return 0;
  const pos = index.byId.get(activeId);
  return pos !== undefined ? ((pos + 1) / index.timed.length) * 100 : 0;
});

const viewerSegments = computed(() => lessonIndex.value?.viewerSegments ?? []);

const audioProgressPercent = computed(() => sceneViewerRef.value?.progressPercent ?? 0);

// 移动端内嵌极速查词（<1ms）
const handleMobileWordLookup = (token: string) => {
  lookupWord.value = token;
  lookupEntry.value = lookupWordInLesson(lessonIndex.value, vocabWords.value, token);
  lookupSheetVisible.value = true;
};

// 记录当前点击的句子起止时间
const singlePlayStartTime = ref<number | null>(null);
const singlePlayEndTime = ref<number | null>(null);

const handleTimeUpdate = (time: number) => {
  currentTime.value = time;

  // 每 5 秒记录一次学习进度
  if (Math.abs(time - lastProgressSave) > 5) {
    lastProgressSave = time;
    saveProgress(time);
  }

  if (playMode.value === 'shadowing') {
    handleShadowing(time);
  }
};

// 核心逻辑：利用 requestAnimationFrame 实现高精度的停止控制
let rafId: number | null = null;

const startMonitoring = () => {
  const monitor = () => {
    const audioPlayer = sceneViewerRef.value?.audioPlayerRef;
    if (!audioPlayer || playMode.value === 'continuous' || singlePlayEndTime.value === null) {
      stopMonitoring();
      return;
    }
    
    const audioEl = audioPlayer.innerAudio;
    if (audioEl) {
      // Buffer time before stopping/looping - set to minimal value for precise control
      const bufferTime = 0.05;
      if (audioEl.currentTime >= singlePlayEndTime.value + bufferTime) {
        if (playMode.value === 'single') {
          audioPlayer.pause();
          singlePlayEndTime.value = null;
          stopMonitoring();
          return;
        } else if (playMode.value === 'repeat' && singlePlayStartTime.value !== null) {
          audioPlayer.playAt(singlePlayStartTime.value);
        }
      }
    }
    rafId = requestAnimationFrame(monitor);
  };
  rafId = requestAnimationFrame(monitor);
};

const stopMonitoring = () => {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
};

const handleSegmentClick = (segment: any) => {
  activeTab.value = 'script';
  const audioPlayer = sceneViewerRef.value?.audioPlayerRef;
  if (!audioPlayer) return;

  if (segment.startTime !== undefined) {
    const audioEl = audioPlayer.innerAudio;
    // 如果点击的是当前正在播放的句子，再次点击则暂停
    if (activeSegmentId.value === segment.id && audioEl && !audioEl.paused) {
      audioPlayer.pause();
      return;
    }

    stopMonitoring(); 
    if (playMode.value === 'single' || playMode.value === 'repeat') {
      lastClickedSegmentId.value = segment.id; // Track last clicked segment
      singlePlayStartTime.value = segment.startTime;
      singlePlayEndTime.value = segment.endTime;
      audioPlayer.playAt(segment.startTime);
      nextTick(() => startMonitoring());
    } else {
      // continuous / shadowing 模式：点句即从该句起连续播放
      lastClickedSegmentId.value = null;
      singlePlayStartTime.value = null;
      singlePlayEndTime.value = null;
      clearShadowTimer();
      shadowLastSegId = segment.id;
      audioPlayer.playAt(segment.startTime);
    }
  } else {
    // If no timing, clicking a segment just toggles main playback
    if (audioPlayer.innerAudio?.paused) {
      audioPlayer.innerAudio.play();
    } else {
      audioPlayer.innerAudio?.pause();
    }
  }
};

// 模式切换时清理
watch(playMode, (newMode) => {
  if (newMode !== 'shadowing') {
    clearShadowTimer();
    shadowLastSegId = null;
  }
  if (newMode === 'continuous' || newMode === 'shadowing') {
    lastClickedSegmentId.value = null; // Clear highlight when switching to continuous
    singlePlayStartTime.value = null;
    singlePlayEndTime.value = null;
    stopMonitoring();
  } else if (activeSegmentId.value && lessonData.value) {
    const segment = lessonData.value.segments.find((s: any) => s.id === activeSegmentId.value);
    if (segment) {
      singlePlayStartTime.value = segment.startTime;
      singlePlayEndTime.value = segment.endTime;
      startMonitoring();
    }
  }
});

// 监听活跃片段变化，自动滚动与滑动窗口预取
watch(activeSegmentId, async (newId) => {
  if (newId) {
    await nextTick();
    scriptRef.value?.scrollToActive(newId);
    scheduleIdlePreload(300);
  }
});

// 计算上一课和下一课
const navigation = computed(() => {
  if (!props.lesson?.id) return { prev: null, next: null };
  
  // 查找当前课程所在的课本
  const book = curriculum.books.find(b => b.lessons.some(l => l.id === props.lesson.id));
  if (!book) return { prev: null, next: null };
  
  const allLessons = book.lessons;
  const currentIdx = allLessons.findIndex(l => l.id === props.lesson.id);
  
  return {
    prev: currentIdx > 0 ? allLessons[currentIdx - 1] : null,
    next: currentIdx < allLessons.length - 1 ? allLessons[currentIdx + 1] : null
  };
});

// 快捷键帮助浮层状态
const showShortcutHelp = ref(false);

// 快捷键轻量视觉反馈 Toast
const toastText = ref('');
const showToastNotification = ref(false);
let toastTimer: number | null = null;

const showToast = (msg: string) => {
  toastText.value = msg;
  showToastNotification.value = true;
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    showToastNotification.value = false;
    toastTimer = null;
  }, 1000);
};

// 档位变速调节（0.75x ~ 2.0x）
const changePlaybackRate = (delta: number) => {
  let currentIdx = playbackRates.indexOf(playbackRate.value);
  if (currentIdx === -1) {
    let minDiff = Infinity;
    playbackRates.forEach((r, idx) => {
      const diff = Math.abs(r - playbackRate.value);
      if (diff < minDiff) {
        minDiff = diff;
        currentIdx = idx;
      }
    });
  }
  const newIdx = Math.max(0, Math.min(playbackRates.length - 1, currentIdx + delta));
  playbackRate.value = playbackRates[newIdx]!;
  showToast(`播放速度：${playbackRate.value === 1.0 ? '1.0x' : playbackRate.value + 'x'}`);
};

// 重听当前句（从当前句起始位置重新播放）
const replaySegment = (segment: any) => {
  const audioPlayer = sceneViewerRef.value?.audioPlayerRef;
  if (!audioPlayer) return;

  if (segment && segment.startTime !== undefined) {
    stopMonitoring();
    if (playMode.value === 'single' || playMode.value === 'repeat') {
      lastClickedSegmentId.value = segment.id;
      singlePlayStartTime.value = segment.startTime;
      singlePlayEndTime.value = segment.endTime;
      audioPlayer.playAt(segment.startTime);
      nextTick(() => startMonitoring());
    } else {
      lastClickedSegmentId.value = null;
      singlePlayStartTime.value = null;
      singlePlayEndTime.value = null;
      clearShadowTimer();
      shadowLastSegId = segment.id;
      audioPlayer.playAt(segment.startTime);
    }
  } else {
    audioPlayer.playAt(0);
  }
};

// 快捷键处理
const handleKeyDown = (e: KeyboardEvent) => {
  if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;

  // 快捷键帮助浮层打开时，按 Escape 或 ? 键关闭
  if (showShortcutHelp.value) {
    if (e.key === 'Escape' || e.code === 'Escape' || e.key === '?') {
      e.preventDefault();
      showShortcutHelp.value = false;
      return;
    }
  }

  // 问号键：打开/关闭快捷键帮助浮层
  if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) {
    e.preventDefault();
    showShortcutHelp.value = !showShortcutHelp.value;
    return;
  }

  const audioPlayer = sceneViewerRef.value?.audioPlayerRef;
  if (!audioPlayer || !lessonData.value) return;

  const segments = lessonData.value.segments;
  const currentIndex = segments.findIndex((s: any) => s.id === activeSegmentId.value);

  // 减号键降速 / 等号键升速
  if (e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
    e.preventDefault();
    changePlaybackRate(-1);
    return;
  }
  if (e.key === '=' || e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd') {
    e.preventDefault();
    changePlaybackRate(1);
    return;
  }

  switch (e.code) {
    case 'Space':
      e.preventDefault();
      if (audioPlayer.innerAudio?.paused) {
        audioPlayer.innerAudio.play();
      } else {
        audioPlayer.innerAudio?.pause();
      }
      break;

    case 'ArrowLeft':
      e.preventDefault();
      if (currentIndex > 0) {
        handleSegmentClick(segments[currentIndex - 1]);
      } else if (currentIndex === 0) {
        audioPlayer.playAt(0);
      } else {
        // 如果当前不在任何片段中，找到前一个最近的片段
        const prevIdx = segments.reduce((acc: number, s: any, idx: number) => 
          s.startTime < currentTime.value ? idx : acc, -1);
        if (prevIdx !== -1) handleSegmentClick(segments[prevIdx]);
      }
      break;

    case 'ArrowRight':
      e.preventDefault();
      if (currentIndex !== -1 && currentIndex < segments.length - 1) {
        handleSegmentClick(segments[currentIndex + 1]);
      } else if (currentIndex === -1) {
        // 如果当前不在任何片段中，找到后一个最近的片段
        const nextIdx = segments.findIndex((s: any) => s.startTime > currentTime.value);
        if (nextIdx !== -1) handleSegmentClick(segments[nextIdx]);
      }
      break;

    case 'KeyR': {
      e.preventDefault();
      if (currentIndex !== -1) {
        replaySegment(segments[currentIndex]);
      } else {
        const prevIdx = segments.reduce((acc: number, s: any, idx: number) => 
          s.startTime < currentTime.value ? idx : acc, -1);
        if (prevIdx !== -1) {
          replaySegment(segments[prevIdx]);
        } else if (segments.length > 0) {
          replaySegment(segments[0]);
        } else {
          audioPlayer.playAt(0);
        }
      }
      showToast('重听当前句');
      break;
    }

    case 'KeyL': {
      e.preventDefault();
      const modes: Array<'continuous' | 'single' | 'repeat' | 'shadowing'> = [
        'continuous',
        'single',
        'repeat',
        'shadowing'
      ];
      const modeLabels: Record<string, string> = {
        continuous: '连读模式',
        single: '点读模式',
        repeat: '循环模式',
        shadowing: '跟读模式'
      };
      const idx = modes.indexOf(playMode.value);
      const nextMode = modes[(idx + 1) % modes.length]!;
      playMode.value = nextMode;
      showToast(`播放模式：${modeLabels[nextMode]}`);
      break;
    }

    case 'KeyT':
      e.preventDefault();
      showTranslation.value = !showTranslation.value;
      showToast(`译文显示：${showTranslation.value ? '已开启' : '已关闭'}`);
      break;

    case 'KeyB':
      e.preventDefault();
      blindMode.value = !blindMode.value;
      showToast(`盲听模式：${blindMode.value ? '已开启' : '已关闭'}`);
      break;
  }
};

// ---- 移动端 / 锁屏控制统一入口 ----
const togglePlayFromControl = () => {
  unlockIOSAudio();
  sceneViewerRef.value?.audioPlayerRef?.togglePlay();
};

const goPrevSegment = () => {
  unlockIOSAudio();
  const segments = lessonData.value?.segments || [];
  if (!segments.length) return;
  const currentIndex = segments.findIndex((s: any) => s.id === activeSegmentId.value);
  if (currentIndex > 0) {
    handleSegmentClick(segments[currentIndex - 1]);
  } else if (currentIndex === 0) {
    sceneViewerRef.value?.audioPlayerRef?.playAt(0);
  } else {
    const prevIdx = segments.reduce((acc: number, s: any, idx: number) =>
      s.startTime < currentTime.value ? idx : acc, -1);
    if (prevIdx !== -1) handleSegmentClick(segments[prevIdx]);
  }
};

const goNextSegment = () => {
  unlockIOSAudio();
  const segments = lessonData.value?.segments || [];
  if (!segments.length) return;
  const currentIndex = segments.findIndex((s: any) => s.id === activeSegmentId.value);
  if (currentIndex !== -1 && currentIndex < segments.length - 1) {
    handleSegmentClick(segments[currentIndex + 1]);
  } else if (currentIndex === -1) {
    const nextIdx = segments.findIndex((s: any) => s.startTime > currentTime.value);
    if (nextIdx !== -1) handleSegmentClick(segments[nextIdx]);
  }
};

const replayCurrentSegment = () => {
  unlockIOSAudio();
  const segments = lessonData.value?.segments || [];
  const currentIndex = segments.findIndex((s: any) => s.id === activeSegmentId.value);
  if (currentIndex !== -1) {
    replaySegment(segments[currentIndex]);
  } else if (segments.length > 0) {
    replaySegment(segments[0]);
  } else {
    sceneViewerRef.value?.audioPlayerRef?.playAt(0);
  }
  showToast('重听当前句');
};

const cyclePlayMode = () => {
  const modes: Array<'continuous' | 'single' | 'repeat' | 'shadowing'> = [
    'continuous',
    'single',
    'repeat',
    'shadowing',
  ];
  const modeLabels: Record<string, string> = {
    continuous: '连读模式',
    single: '点读模式',
    repeat: '循环模式',
    shadowing: '跟读模式',
  };
  const idx = modes.indexOf(playMode.value);
  const nextMode = modes[(idx + 1) % modes.length]!;
  playMode.value = nextMode;
  showToast(`播放模式：${modeLabels[nextMode]}`);
};

const cyclePlaybackRate = () => {
  const idx = playbackRates.indexOf(playbackRate.value);
  const nextRate = playbackRates[(idx + 1) % playbackRates.length] ?? 1.0;
  playbackRate.value = nextRate;
  showToast(`播放速度：${nextRate === 1.0 ? '1.0x' : nextRate + 'x'}`);
};

// 同步播放状态到 iOS 锁屏 / 灵动岛 Media Session
watch([isPlaying, playbackRate], () => {
  const duration = sceneViewerRef.value?.localDuration ?? 0;
  updateMediaSessionPlaybackState(isPlaying.value, currentTime.value, duration, playbackRate.value);
});

watch(currentImage, (img) => {
  if (lessonData.value && img) {
    updateMediaSessionMetadata(lessonData.value.title, 'New Concept English', img);
  }
});

// iOS Standalone PWA 左边缘右滑返回目录手势
let edgeSwipeStartX = -1;
let edgeSwipeStartY = -1;
const onTouchStartEdge = (e: TouchEvent) => {
  if (window.innerWidth >= 1024 || e.touches.length !== 1) {
    edgeSwipeStartX = -1;
    return;
  }
  const t = e.touches[0]!;
  if (t.clientX <= 24) {
    edgeSwipeStartX = t.clientX;
    edgeSwipeStartY = t.clientY;
  } else {
    edgeSwipeStartX = -1;
  }
};
const onTouchEndEdge = (e: TouchEvent) => {
  if (edgeSwipeStartX < 0 || !e.changedTouches.length) return;
  const t = e.changedTouches[0]!;
  const dx = t.clientX - edgeSwipeStartX;
  const dy = Math.abs(t.clientY - edgeSwipeStartY);
  edgeSwipeStartX = -1;
  if (dx > 80 && dy < 60) {
    emit('back');
  }
};

onMounted(() => {
  if (props.lesson?.id) {
    loadLessonData(props.lesson.id);
  }
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('touchstart', onTouchStartEdge, { passive: true });
  window.addEventListener('touchend', onTouchEndEdge, { passive: true });
  bindMediaSessionHandlers({
    onPlay: () => {
      unlockIOSAudio();
      sceneViewerRef.value?.audioPlayerRef?.innerAudio?.play().catch(() => {});
    },
    onPause: () => {
      sceneViewerRef.value?.audioPlayerRef?.pause();
    },
    onPrevSegment: goPrevSegment,
    onNextSegment: goNextSegment,
    onSeekTo: (t) => sceneViewerRef.value?.seekTo?.(t),
  });
});

onUnmounted(() => {
  cancelCurrentPreload();
  window.removeEventListener('keydown', handleKeyDown);
  window.removeEventListener('touchstart', onTouchStartEdge);
  window.removeEventListener('touchend', onTouchEndEdge);
  clearMediaSessionHandlers();
  clearShadowTimer();
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  // 离开课程时保存最终进度
  saveProgress(currentTime.value);
});
</script>

<template>
  <div class="lesson-page min-h-screen pb-32 lg:pb-44">
    <LessonHeader
      v-if="lessonData"
      :title="lessonData.title"
      :offline-cached="offlineCached"
      :caching-offline="cachingOffline"
      @back="emit('back')"
      @support-click="donationModalRef?.openDonation()"
      @cache-offline="handleCacheOffline"
    />

    <main v-if="lessonData" class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
      <!-- 学习动线：桌面端保留完整步骤条；移动端隐藏避免挤压首屏，完成标记融入标签栏右侧 -->
      <div class="hidden lg:block">
        <LearningPath
          v-if="hasFullLoop(lessonData.id)"
          :completed="completed"
          @open-vocab="activeTab = 'vocab'"
          @open-grammar="activeTab = 'grammar'; grammarMapRef?.openStudy()"
          @open-script="activeTab = 'script'"
          @toggle-complete="toggleCompleted"
        />
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-10">
        <!-- 桌面端左栏 / 移动端顶部紧凑吸顶画布 -->
        <div class="lg:col-span-5 sticky top-14 lg:top-20 z-20 self-start bg-base/95 lg:bg-transparent backdrop-blur-md lg:backdrop-blur-none -mx-4 px-4 pt-2 pb-3 lg:mx-0 lg:px-0 lg:pt-0 lg:pb-0 border-b border-line lg:border-b-0">
          <SceneViewer
            ref="sceneViewerRef"
            :current-image="currentImage"
            :current-clip="currentClip"
            :active-segment-id="activeSegmentId"
            :audio-src="resolvePath(lessonData.audio)"
            :playback-rate="playbackRate"
            :progress="segmentProgressPercent"
            :segments-count="lessonData.segments.length"
            :lesson-title="lessonData.title"
            :loop="playMode === 'continuous'"
            :segments="viewerSegments"
            @timeupdate="handleTimeUpdate"
            @play="isPlaying = true"
            @pause="isPlaying = false"
          />
        </div>

        <!-- 右栏：学习 Tab（核心单词 → 核心语法 → 课文对话） -->
        <div class="lg:col-span-7 min-w-0">
          <div class="flex items-center justify-between gap-2 mb-4 lg:mb-5">
            <div class="inline-flex items-center gap-1 p-1 rounded-xl bg-raised border border-line overflow-x-auto no-scrollbar">
              <button
                v-if="vocabCount > 0"
                type="button"
                @click="activeTab = 'vocab'"
                class="px-3 lg:px-3.5 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                :class="activeTab === 'vocab'
                  ? 'bg-btn text-btn-fg shadow-xs'
                  : 'text-ink-soft hover:text-ink'"
              >
                <span>核心单词</span>
                <span class="font-mono text-[10px] opacity-75">{{ vocabCount }}</span>
              </button>
              <button
                type="button"
                @click="activeTab = 'grammar'"
                class="px-3 lg:px-3.5 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                :class="activeTab === 'grammar'
                  ? 'bg-btn text-btn-fg shadow-xs'
                  : 'text-ink-soft hover:text-ink'"
              >
                核心语法
              </button>
              <button
                type="button"
                @click="activeTab = 'script'"
                class="px-3 lg:px-3.5 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                :class="activeTab === 'script'
                  ? 'bg-btn text-btn-fg shadow-xs'
                  : 'text-ink-soft hover:text-ink'"
              >
                课文对话
              </button>
            </div>

            <!-- 移动端快捷“标记学完”按钮（桌面端在 LearningPath 里已有） -->
            <button
              v-if="hasFullLoop(lessonData.id)"
              type="button"
              @click="toggleCompleted"
              class="lg:hidden flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-bold transition-colors cursor-pointer shrink-0"
              :class="completed
                ? 'is-done'
                : 'border-dashed border-line-strong text-ink-soft'"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="3" stroke="currentColor" class="w-3 h-3">
                <path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" />
              </svg>
              <span>{{ completed ? '已学完' : '学完' }}</span>
            </button>
          </div>

          <div v-show="activeTab === 'vocab' && vocabCount > 0">
            <VocabList :lesson-id="lessonData.id" @loaded="onVocabLoaded" @next="activeTab = 'grammar'" />
          </div>

          <div v-show="activeTab === 'grammar'">
            <GrammarMap ref="grammarMapRef" :lesson-id="lessonData.id" @next="activeTab = 'script'" />
          </div>

          <div v-show="activeTab === 'script'">
            <DialogueScript
              ref="scriptRef"
              :segments="lessonData.segments"
              :active-segment-id="activeSegmentId"
              v-model:play-mode="playMode"
              v-model:playback-rate="playbackRate"
              v-model:show-translation="showTranslation"
              v-model:blind-mode="blindMode"
              :playback-rates="playbackRates"
              :is-playing="isPlaying"
              @segment-click="handleSegmentClick"
              @word-click="handleMobileWordLookup"
            />
          </div>
        </div>
      </div>

      <!-- Quick Navigation：移动端紧凑单行双卡片，桌面端保持原样 -->
      <div class="mt-10 lg:mt-14 pt-6 lg:pt-8 border-t border-line grid grid-cols-2 gap-3 lg:gap-6 animate-fade-in">
        <button
          v-if="navigation.prev"
          @click="emit('select-course', navigation.prev)"
          @pointerenter="prefetchLesson(navigation.prev.id, true)"
          class="flex items-center gap-2.5 lg:gap-4 p-3.5 lg:p-5 rounded-xl bg-raised border border-line hover:border-line-strong hover:bg-hovered/40 shadow-xs hover:shadow-md transition-all duration-300 group text-left cursor-pointer min-w-0"
        >
          <div class="w-8 h-8 lg:w-11 lg:h-11 rounded-xl bg-hovered border border-line flex items-center justify-center text-ink-mute group-hover:text-ink group-hover:border-line-strong transition-all duration-300 shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5 lg:w-4 lg:h-4 group-hover:-translate-x-0.5 transition-transform">
              <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
          </div>
          <div class="overflow-hidden min-w-0">
            <div class="text-[10px] lg:text-xs font-mono font-bold text-ink-mute uppercase tracking-wider mb-0.5 lg:mb-1">
              <span class="hidden lg:inline">Previous Lesson</span>
              <span class="lg:hidden">Prev</span>
            </div>
            <div class="font-display text-sm lg:text-xl font-bold text-ink group-hover:text-ink transition-colors truncate">
              {{ navigation.prev.title }}: {{ navigation.prev.subtitle }}
            </div>
          </div>
        </button>
        <div v-else class="block"></div>

        <button
          v-if="navigation.next"
          @click="emit('select-course', navigation.next)"
          @pointerenter="prefetchLesson(navigation.next.id, true)"
          class="flex items-center justify-end gap-2.5 lg:gap-4 p-3.5 lg:p-5 rounded-xl bg-raised border border-line hover:border-line-strong hover:bg-hovered/40 shadow-xs hover:shadow-md transition-all duration-300 group text-right cursor-pointer min-w-0"
        >
          <div class="overflow-hidden min-w-0">
            <div class="text-[10px] lg:text-xs font-mono font-bold text-ink-mute uppercase tracking-wider mb-0.5 lg:mb-1">
              <span class="hidden lg:inline">Next Lesson</span>
              <span class="lg:hidden">Next</span>
            </div>
            <div class="font-display text-sm lg:text-xl font-bold text-ink group-hover:text-ink transition-colors truncate">
              {{ navigation.next.title }}: {{ navigation.next.subtitle }}
            </div>
          </div>
          <div class="w-8 h-8 lg:w-11 lg:h-11 rounded-xl bg-hovered border border-line flex items-center justify-center text-ink-mute group-hover:text-ink group-hover:border-line-strong transition-all duration-300 shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5 lg:w-4 lg:h-4 group-hover:translate-x-0.5 transition-transform">
              <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
            </svg>
          </div>
        </button>
      </div>
    </main>

    <!-- 移动端专属单手拇指控制栏 -->
    <MobilePlayerDock
      v-if="lessonData"
      :is-playing="isPlaying"
      :play-mode="playMode"
      :playback-rate="playbackRate"
      :progress-percent="audioProgressPercent"
      @toggle-play="togglePlayFromControl"
      @prev-segment="goPrevSegment"
      @next-segment="goNextSegment"
      @replay-segment="replayCurrentSegment"
      @cycle-mode="cyclePlayMode"
      @cycle-rate="cyclePlaybackRate"
    />

    <!-- 移动端零延迟内嵌查词抽屉 -->
    <WordLookupSheet
      :visible="lookupSheetVisible"
      :word="lookupWord"
      :entry="lookupEntry"
      @close="lookupSheetVisible = false"
    />

    <!-- Completion Card：手动标记学完后的轻量提示 -->
    <Transition name="completion">
      <div
        v-if="showCompletionCard"
        class="fixed bottom-24 lg:bottom-6 right-4 lg:right-6 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-raised border border-line shadow-2xl p-5"
      >
        <button
          @click="showCompletionCard = false"
          class="absolute top-3 right-3 w-6 h-6 rounded-full flex items-center justify-center text-ink-mute hover:text-ink hover:bg-hovered transition-colors cursor-pointer"
        >
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
          </svg>
        </button>

        <div class="flex items-center gap-3 mb-4">
          <div class="w-9 h-9 rounded-full bg-btn flex items-center justify-center shadow-xs text-btn-fg shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="3" stroke="currentColor" class="w-4.5 h-4.5">
              <path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" />
            </svg>
          </div>
          <div>
            <p class="text-sm font-bold text-ink">已标记学完</p>
            <p class="text-xs text-ink-mute font-mono">已记入学习进度</p>
          </div>
        </div>

        <button
          v-if="navigation.next"
          @click="emit('select-course', navigation.next)"
          class="btn-primary w-full py-2.5 !rounded-xl text-xs font-bold transition-all cursor-pointer"
        >
          下一课：{{ navigation.next.title }} →
        </button>

        <button
          @click="showWechatQr = !showWechatQr"
          class="mt-3 w-full text-center text-xs text-ink-mute hover:text-ink transition-colors cursor-pointer"
        >
          觉得有用？加作者微信交流学习
        </button>
        <img
          v-if="showWechatQr"
          src="/images/wechat_qr.png"
          alt="作者微信"
          class="mt-2 w-40 mx-auto rounded-xl border border-line"
        />
      </div>
    </Transition>

    <!-- Loading State -->
    <div v-if="!lessonData" class="flex items-center justify-center min-h-[60vh]">
      <div class="flex flex-col items-center gap-4">
        <div class="w-12 h-12 border-4 border-line border-t-ink rounded-full animate-spin"></div>
        <p class="text-sm font-bold text-ink-mute uppercase tracking-widest">Loading Lesson...</p>
      </div>
    </div>
    <!-- 操作反馈 Toast（1秒后淡出） -->
    <Transition name="toast">
      <div
        v-if="showToastNotification"
        class="fixed top-20 left-1/2 -translate-x-1/2 z-50 pointer-events-none flex items-center gap-2 px-4 py-2 rounded-full bg-raised border border-line shadow-lg backdrop-blur-md whitespace-nowrap"
      >
        <span class="w-2 h-2 rounded-full bg-accent"></span>
        <span class="text-xs font-bold text-ink tracking-wide">{{ toastText }}</span>
      </div>
    </Transition>

    <!-- 快捷键帮助浮层 -->
    <ShortcutHelp
      :visible="showShortcutHelp"
      @close="showShortcutHelp = false"
      @update:visible="showShortcutHelp = $event"
    />

    <DonationModal ref="donationModalRef" />
  </div>
</template>

<style scoped>
/* 快捷键提示 Toast 动画 */
.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s ease, transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}

/* 完成卡滑入动画 */
.completion-enter-active,
.completion-leave-active {
  transition: all 0.35s cubic-bezier(0.16, 1, 0.3, 1);
}

.completion-enter-from,
.completion-leave-to {
  opacity: 0;
  transform: translateY(16px);
}

.lesson-page {
  /* 跟随主题，不写死颜色（BRAND.md §配色） */
  background: var(--bg-base);
}
</style>
