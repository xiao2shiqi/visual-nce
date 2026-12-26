<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue';

interface Example { en: string; zh?: string; note?: string }
interface Section { heading: string; body: string; examples?: Example[] }
interface Topic {
  id: string;
  title: string;
  subtitle: string;
  refUnit?: number | null;
  sections: Section[];
}

const props = defineProps<{ lessonId: string }>();

const show = ref(false);
const note = ref('');
const topics = ref<Topic[]>([]);
const activeIdx = ref(0);

const modules = import.meta.glob('../data/grammar/*.json');

// LessonView 切课时复用本组件，必须丢掉上一课的讲解缓存，否则会显示上一课的内容
watch(() => props.lessonId, () => {
  topics.value = [];
  note.value = '';
  activeIdx.value = 0;
  show.value = false;
});

// topicIdx：grammar-map 第 i 个要点对应讲解第 i 个 topic；要点可能附带额外参考 Unit，按序号打开才不会错位
const open = async (refUnit?: number, topicIdx?: number) => {
  if (!topics.value.length) {
    const loader = modules[`../data/grammar/${props.lessonId}.json`];
    if (!loader) return;
    const data = (await loader()) as any;
    note.value = data.default?.note ?? data.note ?? '';
    topics.value = (data.default?.topics ?? data.topics ?? []) as Topic[];
  }
  if (topicIdx != null && topicIdx < topics.value.length) {
    activeIdx.value = topicIdx;
  } else if (refUnit != null) {
    const idx = topics.value.findIndex((t) => t.refUnit === refUnit);
    if (idx >= 0) activeIdx.value = idx;
  }
  show.value = true;
};

const close = () => { show.value = false; };

// 弹窗打开时锁住背景页面滚动
watch(show, (v) => {
  document.body.style.overflow = v ? 'hidden' : '';
});
onUnmounted(() => {
  document.body.style.overflow = '';
});

defineExpose({ open });

const activeTopic = computed(() => topics.value[activeIdx.value]);
</script>

<template>
  <Teleport to="body">
    <Transition name="fade" :duration="200">
      <div v-if="show" class="fixed inset-0 z-50 flex items-center justify-center p-4 overlay backdrop-blur-sm" @click.self="close">
        <div class="bg-raised w-full max-w-3xl max-h-[88vh] rounded-xl shadow-2xl relative overflow-hidden animate-scale-up flex flex-col">

          <!-- Close -->
          <button @click="close" class="absolute top-4 right-4 z-10 p-2 rounded-full hover:bg-hovered transition-colors text-ink-mute hover:text-ink-soft">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-6 h-6">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>

          <!-- Header + Tabs -->
          <div class="px-8 pt-8 pb-4 border-b border-line">
            <div class="flex items-center gap-2 mb-1">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4 text-ink-mute">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />
              </svg>
              <h2 class="text-lg font-black text-ink">课前语法预习</h2>
            </div>
            <p class="text-xs text-ink-mute font-medium mb-4">先懂语法，再听故事——听的时候你会「对上号」</p>
            <div class="flex gap-2">
              <button
                v-for="(t, i) in topics"
                :key="t.id"
                @click="activeIdx = i"
                class="px-4 py-2 rounded-xl text-sm font-bold transition-all border"
                :class="i === activeIdx
                  ? 'bg-btn text-btn-fg border-line-strong shadow-md shadow-zinc-900/15'
                  : 'bg-raised text-ink-soft border-line hover:border-line-strong hover:text-ink'"
              >
                {{ t.title }}
              </button>
            </div>
          </div>

          <!-- Body -->
          <div v-if="activeTopic" class="overflow-y-auto overscroll-contain px-8 py-6 space-y-8">

            <!-- 讲解 -->
            <div>
              <div class="flex items-baseline gap-2 mb-4">
                <h3 class="text-base font-black text-ink">{{ activeTopic.title }}</h3>
                <span class="text-xs font-semibold text-ink-mute">{{ activeTopic.subtitle }}</span>
              </div>

              <div class="space-y-5">
                <div v-for="(sec, si) in activeTopic.sections" :key="si">
                  <h4 class="text-sm font-bold text-ink-soft mb-1.5 flex items-center gap-2">
                    <span class="w-1.5 h-1.5 rounded-full bg-line-strong"></span>
                    {{ sec.heading }}
                  </h4>
                  <p class="text-sm text-ink-soft leading-relaxed mb-2">{{ sec.body }}</p>
                  <div v-if="sec.examples?.length" class="space-y-1.5 pl-3.5">
                    <div v-for="(ex, ei) in sec.examples" :key="ei" class="text-sm bg-hovered/60 border border-line rounded-md px-3 py-2">
                      <span class="font-semibold text-ink">{{ ex.en }}</span>
                      <span v-if="ex.zh" class="text-ink-soft ml-2">{{ ex.zh }}</span>
                      <div v-if="ex.note" class="text-xs text-red-500 font-medium mt-0.5">{{ ex.note }}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- 学完闭环 -->
            <div class="border-t border-line pt-5 space-y-4">
              <button
                v-if="activeIdx < topics.length - 1"
                @click="activeIdx++"
                class="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold bg-btn text-btn-fg shadow-md shadow-zinc-900/15 transition-all"
              >
                下一个语法点：{{ topics[activeIdx + 1]?.title }}
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4">
                  <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                </svg>
              </button>
              <button
                v-else
                @click="close"
                class="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold btn-primary shadow-md transition-all"
              >
                学完了，开始听课
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z" />
                </svg>
              </button>
              <p class="text-[11px] text-ink-mute leading-relaxed">{{ note }}</p>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
.animate-scale-up {
  animation: scaleUp 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}
@keyframes scaleUp {
  from { opacity: 0; transform: scale(0.95); }
  to { opacity: 1; transform: scale(1); }
}
</style>
