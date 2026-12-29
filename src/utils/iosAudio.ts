/**
 * iOS Safari / Standalone PWA 音频专项能力：
 * 1. Media Session API：支持 iOS 锁屏界面封面/标题与 AirPods 线控（播放/暂停/上句/下句/拖拽）。
 * 2. 跟读模式 iOS 音频会话保活：在用户首次手势时解锁 Web Audio，跟读停顿期播放极微弱静音缓冲，
 *    避免 iOS Safari 回收播放权限导致 setTimeout 后 audio.play() 被拦截。
 */

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onPrevSegment: () => void;
  onNextSegment: () => void;
  onSeekTo?: (time: number) => void;
}

let audioCtx: AudioContext | null = null;
let keepAliveSource: AudioBufferSourceNode | null = null;

/**
 * 在用户手势事件内调用，解锁 iOS AudioContext。
 */
export function unlockIOSAudio(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  } catch {
    // 忽略受限环境错误
  }
}

/**
 * 跟读停顿期间开启静音保活，防止 iOS 释放音频焦点与锁屏会话。
 */
export function startSilenceKeepAlive(): void {
  if (!audioCtx) unlockIOSAudio();
  if (!audioCtx) return;
  stopSilenceKeepAlive();
  try {
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = audioCtx.createGain();
    gain.gain.value = 0.0001;
    source.connect(gain);
    gain.connect(audioCtx.destination);
    source.start();
    keepAliveSource = source;
  } catch {
    // 静默回退
  }
}

export function stopSilenceKeepAlive(): void {
  if (keepAliveSource) {
    try {
      keepAliveSource.stop();
      keepAliveSource.disconnect();
    } catch {
      // 忽略已停止状态
    }
    keepAliveSource = null;
  }
}

/**
 * 更新 iOS 锁屏 / 灵动岛 Media Session 元数据
 */
export function updateMediaSessionMetadata(
  title: string,
  subtitle: string,
  artworkUrl?: string
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    const absArt = artworkUrl
      ? new URL(artworkUrl, window.location.origin).href
      : undefined;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: title || 'Visual NCE',
      artist: subtitle || 'New Concept English',
      album: 'Visual NCE',
      artwork: absArt
        ? [
            { src: absArt, sizes: '512x512', type: 'image/webp' },
            { src: absArt, sizes: '256x256', type: 'image/webp' },
          ]
        : [],
    });
  } catch {
    // 部分老版本浏览器不支持 MediaMetadata 构造
  }
}

export function bindMediaSessionHandlers(handlers: MediaSessionHandlers): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const safeSet = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      // 忽略不支持的 action
    }
  };
  safeSet('play', () => handlers.onPlay());
  safeSet('pause', () => handlers.onPause());
  safeSet('previoustrack', () => handlers.onPrevSegment());
  safeSet('nexttrack', () => handlers.onNextSegment());
  if (handlers.onSeekTo) {
    safeSet('seekto', (details) => {
      if (details.seekTime !== undefined) handlers.onSeekTo!(details.seekTime);
    });
  }
}

export function clearMediaSessionHandlers(): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'] as MediaSessionAction[]) {
    try {
      ms.setActionHandler(action, null);
    } catch {
      // ignore
    }
  }
}

export function updateMediaSessionPlaybackState(
  isPlaying: boolean,
  currentTime?: number,
  duration?: number,
  playbackRate = 1
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    if (
      typeof navigator.mediaSession.setPositionState === 'function' &&
      duration &&
      Number.isFinite(duration) &&
      duration > 0 &&
      currentTime !== undefined &&
      Number.isFinite(currentTime)
    ) {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: playbackRate || 1,
        position: Math.max(0, Math.min(duration, currentTime)),
      });
    }
  } catch {
    // ignore
  }
}
