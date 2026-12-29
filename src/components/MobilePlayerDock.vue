<script setup lang="ts">
/**
 * 移动端单手拇指控制栏（仅 <1024px 显示，桌面端完全不渲染）
 * 遵循 iOS HIG 44pt 触控热区与 BRAND.md 黑白灰语义色规范
 */
const props = defineProps<{
  isPlaying: boolean;
  playMode: 'continuous' | 'single' | 'repeat' | 'shadowing';
  playbackRate: number;
  progressPercent: number;
  canPrev?: boolean;
  canNext?: boolean;
}>();

const emit = defineEmits<{
  (e: 'toggle-play'): void;
  (e: 'prev-segment'): void;
  (e: 'next-segment'): void;
  (e: 'replay-segment'): void;
  (e: 'cycle-mode'): void;
  (e: 'cycle-rate'): void;
}>();

const modeShortLabel: Record<typeof props.playMode, string> = {
  continuous: '连读',
  single: '点读',
  repeat: '循环',
  shadowing: '跟读',
};
</script>

<template>
  <nav
    aria-label="移动端播放控制栏"
    class="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-base/90 backdrop-blur-xl border-t border-line pb-safe"
  >
    <!-- 顶部极细播放进度线 -->
    <div class="h-0.5 w-full bg-hovered overflow-hidden">
      <div
        class="h-full bg-accent transition-[width] duration-150"
        :style="{ width: `${Math.max(0, Math.min(100, progressPercent))}%` }"
      ></div>
    </div>

    <div class="max-w-lg mx-auto px-3 h-16 flex items-center justify-between gap-1">
      <!-- 模式循环 -->
      <button
        type="button"
        @click="emit('cycle-mode')"
        class="min-w-[44px] h-11 px-2 rounded-md flex flex-col items-center justify-center gap-0.5 text-ink-soft active:scale-95 active:bg-hovered transition-all cursor-pointer"
        aria-label="切换播放模式"
      >
        <span
          class="text-[11px] font-bold leading-none"
          :class="playMode !== 'continuous' ? 'text-accent' : 'text-ink'"
        >
          {{ modeShortLabel[playMode] }}
        </span>
        <span class="text-[9px] font-mono text-ink-mute leading-none">模式</span>
      </button>

      <!-- 上一句 -->
      <button
        type="button"
        @click="emit('prev-segment')"
        class="w-11 h-11 rounded-md flex items-center justify-center text-ink active:scale-90 active:bg-hovered transition-all cursor-pointer"
        aria-label="上一句"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="w-5 h-5">
          <path d="M9.195 18.44c1.25.714 2.805-.189 2.805-1.629v-2.34l6.945 3.968c1.25.715 2.805-.188 2.805-1.628V8.69c0-1.44-1.555-2.343-2.805-1.628L12 11.029v-2.34c0-1.44-1.555-2.343-2.805-1.628l-7.108 4.061c-1.26.72-1.26 2.536 0 3.256l7.108 4.061Z" />
        </svg>
      </button>

      <!-- 播放 / 暂停主按钮 -->
      <button
        type="button"
        @click="emit('toggle-play')"
        :aria-label="isPlaying ? '暂停' : '播放'"
        class="w-12 h-12 rounded-full bg-btn text-btn-fg flex items-center justify-center shadow-md active:scale-90 transition-transform cursor-pointer"
      >
        <svg v-if="!isPlaying" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="w-6 h-6 translate-x-0.5">
          <path fill-rule="evenodd" d="M4.5 5.653c0-1.426 1.529-2.33 2.779-1.643l11.54 6.348c1.295.712 1.295 2.573 0 3.285L7.28 19.991c-1.25.687-2.779-.217-2.779-1.643V5.653z" clip-rule="evenodd" />
        </svg>
        <svg v-else xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="w-6 h-6">
          <path fill-rule="evenodd" d="M6.75 5.25a.75.75 0 01.75-.75H9a.75.75 0 01.75.75v13.5a.75.75 0 01-.75.75H7.5a.75.75 0 01-.75-.75V5.25zm7.5 0A.75.75 0 0115 4.5h1.5a.75.75 0 01.75.75v13.5a.75.75 0 01-.75.75H15a.75.75 0 01-.75-.75V5.25z" clip-rule="evenodd" />
        </svg>
      </button>

      <!-- 下一句 -->
      <button
        type="button"
        @click="emit('next-segment')"
        class="w-11 h-11 rounded-md flex items-center justify-center text-ink active:scale-90 active:bg-hovered transition-all cursor-pointer"
        aria-label="下一句"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="w-5 h-5">
          <path d="M5.055 7.06C3.805 6.347 2.25 7.25 2.25 8.69v8.122c0 1.44 1.555 2.343 2.805 1.628L12 14.471v2.34c0 1.44 1.555 2.343 2.805 1.628l7.108-4.061c1.26-.72 1.26-2.536 0-3.256l-7.108-4.061C13.555 6.346 12 7.249 12 8.689v2.34L5.055 7.061Z" />
        </svg>
      </button>

      <!-- 重听本句 -->
      <button
        type="button"
        @click="emit('replay-segment')"
        class="w-11 h-11 rounded-md flex items-center justify-center text-ink-soft active:scale-90 active:bg-hovered transition-all cursor-pointer"
        aria-label="重听当前句"
      >
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-5 h-5">
          <path stroke-linecap="round" stroke-linejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
        </svg>
      </button>

      <!-- 倍速循环 -->
      <button
        type="button"
        @click="emit('cycle-rate')"
        class="min-w-[44px] h-11 px-1.5 rounded-md flex flex-col items-center justify-center gap-0.5 text-ink-soft active:scale-95 active:bg-hovered transition-all cursor-pointer"
        aria-label="切换播放倍速"
      >
        <span
          class="text-[11px] font-mono font-bold leading-none"
          :class="playbackRate !== 1.0 ? 'text-accent' : 'text-ink'"
        >
          {{ playbackRate === 1.0 ? '1.0x' : `${playbackRate}x` }}
        </span>
        <span class="text-[9px] font-mono text-ink-mute leading-none">倍速</span>
      </button>
    </div>
  </nav>
</template>
