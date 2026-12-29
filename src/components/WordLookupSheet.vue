<script setup lang="ts">
import type { WordEntry } from '../utils/segmentIndex';
import { lookupEudic } from '../utils/eudic';

const props = defineProps<{
  visible: boolean;
  word: string;
  entry: WordEntry | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const openEudic = () => {
  if (!props.word) return;
  lookupEudic(props.word);
};
</script>

<template>
  <Transition name="sheet">
    <div
      v-if="visible"
      class="fixed inset-0 z-50 flex items-end justify-center overlay"
      @click.self="emit('close')"
    >
      <div class="w-full max-w-lg bg-raised border-t border-line rounded-t-xl px-5 pt-3 pb-6 pb-safe shadow-2xl">
        <!-- 顶部拖拽把手 -->
        <div class="w-10 h-1 rounded-full bg-line-strong mx-auto mb-4"></div>

        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-baseline gap-2.5 flex-wrap">
              <h3 class="font-display text-2xl font-bold text-ink tracking-tight">{{ entry?.word || word }}</h3>
              <span v-if="entry?.phonetic" class="text-xs font-mono text-ink-mute">{{ entry.phonetic }}</span>
              <span
                v-if="entry?.pos"
                class="px-1.5 py-0.5 rounded-md bg-hovered border border-line text-[11px] font-mono font-bold text-ink-soft"
              >
                {{ entry.pos }}
              </span>
            </div>
            <p v-if="entry?.meaning" class="mt-2 text-sm text-ink-soft leading-relaxed">
              {{ entry.meaning }}
            </p>
            <p v-else class="mt-2 text-xs text-ink-mute">
              本课内置词表未收录该词，可直接用欧路词典查看详细释义与例句。
            </p>
          </div>

          <button
            type="button"
            @click="emit('close')"
            aria-label="关闭查词面板"
            class="w-9 h-9 rounded-full bg-hovered flex items-center justify-center text-ink-soft active:scale-90 transition-transform shrink-0 cursor-pointer"
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.2" stroke="currentColor" class="w-4 h-4">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div class="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            @click="openEudic"
            class="flex-1 py-2.5 px-4 rounded-md btn-primary text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>在欧路词典中查看详情</span>
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-3.5 h-3.5">
              <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
            </svg>
          </button>
          <button
            type="button"
            @click="emit('close')"
            class="py-2.5 px-4 rounded-md btn-secondary text-xs font-bold cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.sheet-enter-active,
.sheet-leave-active {
  transition: opacity 0.18s ease;
}
.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}
</style>
