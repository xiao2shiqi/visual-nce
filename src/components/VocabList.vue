<script setup lang="ts">
import { ref, watch } from 'vue';
import InfoTip from './InfoTip.vue';
import { lookupEudic } from '../utils/eudic';

interface VocabWord {
  word: string;
  phonetic?: string;
  pos?: string;
  meaning: string;
}

const props = defineProps<{
  lessonId: string;
}>();

const emit = defineEmits<{
  (e: 'loaded', count: number, words?: VocabWord[]): void;
  (e: 'next'): void;
}>();

const vocabModules = import.meta.glob('../data/vocab/*.json');
const words = ref<VocabWord[]>([]);
const isOfficial = ref(false);
const hideMeaning = ref(false);
const revealedSet = ref<Set<number>>(new Set());

const loadVocab = async (id: string) => {
  words.value = [];
  isOfficial.value = false;
  revealedSet.value = new Set();
  const loader = vocabModules[`../data/vocab/${id}.json`];
  if (!loader) {
    emit('loaded', 0, []);
    return;
  }
  const mod = (await loader()) as any;
  const data = mod.default ?? mod;
  if (data?.official && Array.isArray(data.words)) {
    isOfficial.value = true;
    words.value = data.words;
    emit('loaded', data.words.length, data.words);
  } else {
    emit('loaded', 0, []);
  }
};

watch(() => props.lessonId, (id) => {
  if (id) loadVocab(id);
}, { immediate: true });

const toggleReveal = (idx: number) => {
  if (!hideMeaning.value) return;
  const next = new Set(revealedSet.value);
  if (next.has(idx)) next.delete(idx);
  else next.add(idx);
  revealedSet.value = next;
};
</script>

<template>
  <section id="vocab-section" v-if="isOfficial && words.length" class="animate-fade-in">
    <div class="flex items-center justify-between gap-2 mb-3">
      <div class="flex items-center gap-2 min-w-0">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5 text-ink-soft shrink-0">
          <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 0 1 0 3.75H5.625a1.875 1.875 0 0 1 0-3.75Z" />
        </svg>
        <span class="text-xs font-mono font-bold text-ink-soft uppercase tracking-wider">本课核心单词</span>
        <span class="text-[11px] font-mono text-ink-mute px-1.5 py-0.5 rounded bg-raised border border-line">
          {{ words.length }}
        </span>
        <InfoTip text="对照《新概念英语 2》原版教材每课「New words and expressions」。点击单词直接唤起欧路词典（未安装时打开网页词典），开启「遮挡释义」可自测记忆。" />
        <span class="text-[11px] text-ink-mute font-medium hidden sm:inline">点击单词查欧路词典</span>
      </div>

      <button
        type="button"
        @click="hideMeaning = !hideMeaning; revealedSet = new Set()"
        class="step-chip px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer shrink-0"
        :title="hideMeaning ? '点击显示全部中文释义' : '点击遮挡中文释义以自测'"
      >
        {{ hideMeaning ? '显示释义' : '遮挡释义' }}
      </button>
    </div>

    <div class="space-y-2">
      <div
        v-for="(item, idx) in words"
        :key="idx"
        @click="toggleReveal(idx)"
        class="flex items-baseline justify-between gap-3 px-3 py-2.5 rounded-lg border border-line bg-raised/60 hover:bg-hovered/60 transition-colors text-xs"
        :class="hideMeaning ? 'cursor-pointer' : ''"
      >
        <div class="flex items-baseline gap-1.5 min-w-0 flex-wrap">
          <button
            type="button"
            @click.stop="lookupEudic(item.word)"
            class="font-bold text-ink hover:underline text-left cursor-pointer inline-flex items-center gap-1"
            title="点击查欧路词典"
          >
            <span>{{ item.word }}</span>
          </button>
          <span v-if="item.phonetic" class="text-[11px] font-mono text-ink-mute">{{ item.phonetic }}</span>
          <span v-if="item.pos" class="text-[11px] font-mono text-ink-soft">{{ item.pos }}</span>
        </div>

        <span
          class="text-right text-ink-soft shrink-0 max-w-[46%] transition-all"
          :class="hideMeaning && !revealedSet.has(idx) ? 'blur-xs select-none opacity-60' : ''"
        >
          {{ item.meaning }}
        </span>
      </div>
    </div>

    <button
      type="button"
      @click="emit('next')"
      class="btn-primary mt-5 w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-xs active:scale-[0.99] cursor-pointer"
    >
      熟悉单词了，下一步：看本课核心语法
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5">
        <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
      </svg>
    </button>
  </section>
</template>
