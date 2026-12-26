<script setup lang="ts">
import InfoTip from './InfoTip.vue';

defineProps<{
  completed: boolean;
}>();

const emit = defineEmits<{
  (e: 'open-vocab'): void;
  (e: 'open-grammar'): void;
  (e: 'open-script'): void;
  (e: 'toggle-complete'): void;
}>();
</script>

<template>
  <!-- 学习动线：告诉学习者进入课程后按什么顺序学（无多余外框，呼吸感浮动） -->
  <section class="mb-6 animate-fade-in">
    <div class="py-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div class="flex items-center gap-2 shrink-0">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5 text-ink-soft">
          <path stroke-linecap="round" stroke-linejoin="round" d="M9 6.75V15m6-6v8.25m.503 3.498 4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 0 0-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0Z" />
        </svg>
        <span class="text-xs font-mono font-bold text-ink-soft uppercase tracking-wider">本课学习动线</span>
        <InfoTip text="建议按「核心单词 → 语法预习 → 听课文 → 循环·跟读」熟读成诵。觉得学完了，点最后那个「标记学完」，点错了再点一次就能取消。" />
      </div>

      <!-- 步骤条 -->
      <div class="flex flex-wrap items-center gap-x-2 gap-y-2">
        <!-- 1 核心单词（可点击定位） -->
        <button
          @click="emit('open-vocab')"
          class="step-chip group flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl cursor-pointer"
          title="点击查看本课核心单词"
        >
          <span class="step-num w-5 h-5 rounded-md text-[11px] font-black flex items-center justify-center">1</span>
          <span class="text-xs font-bold text-ink-soft group-hover:text-ink">核心单词</span>
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="3" stroke="currentColor" class="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
        </button>

        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3 h-3 text-ink-mute shrink-0">
          <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
        </svg>

        <!-- 2 语法预习（可点击） -->
        <button
          @click="emit('open-grammar')"
          class="step-chip group flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl cursor-pointer"
          title="点击打开语法预习"
        >
          <span class="step-num w-5 h-5 rounded-md text-[11px] font-black flex items-center justify-center">2</span>
          <span class="text-xs font-bold text-ink-soft group-hover:text-ink">语法预习</span>
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="3" stroke="currentColor" class="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
        </button>

        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3 h-3 text-ink-mute shrink-0">
          <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
        </svg>

        <!-- 3 听课文（可点击） -->
        <button
          @click="emit('open-script')"
          class="step-chip group flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl cursor-pointer"
          title="点击切换到课文对话"
        >
          <span class="step-num w-5 h-5 rounded-md text-[11px] font-black flex items-center justify-center">3</span>
          <span class="text-xs font-bold text-ink-soft group-hover:text-ink">听课文</span>
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="3" stroke="currentColor" class="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
        </button>

        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3 h-3 text-ink-mute shrink-0">
          <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
        </svg>

        <!-- 4 循环跟读 -->
        <div class="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl border border-line bg-raised text-ink-soft">
          <span class="step-num w-5 h-5 rounded-md text-[11px] font-black flex items-center justify-center">4</span>
          <span class="text-xs font-bold text-ink-soft">循环 · 跟读</span>
        </div>

        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3 h-3 text-ink-mute shrink-0">
          <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
        </svg>

        <!-- 终点：由学习者自己打勾，可反悔 -->
        <button
          @click="emit('toggle-complete')"
          class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border transition-colors cursor-pointer"
          :class="completed
            ? 'is-done'
            : 'border-dashed border-line-strong bg-transparent text-ink-soft hover:text-ink hover:border-line-strong'"
          :title="completed ? '再点一次可取消标记' : '觉得这课学完了就点一下'"
        >
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="3" stroke="currentColor" class="w-3 h-3">
            <path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
          <span class="text-xs font-bold">{{ completed ? '已学完' : '标记学完' }}</span>
        </button>
      </div>
    </div>
  </section>
</template>
