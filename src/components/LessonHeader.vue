<script setup lang="ts">
import { computed } from 'vue';
import ThemeToggle from './ThemeToggle.vue';
/**
 * @author xiaobin
 */
const props = defineProps<{
  title: string;
  subtitle?: string;
  badge?: string;
  offlineCached?: boolean;
  cachingOffline?: boolean;
}>();

const emit = defineEmits(['back', 'supportClick', 'cacheOffline']);

const parsedTitle = computed(() => {
  const m = props.title.match(/^(Lesson\s+\d+):\s*(.*)/i);
  if (!m) return null;
  return { label: m[1]!, name: m[2]! };
});
</script>

<template>
  <header class="sticky top-0 z-30 backdrop-blur-md bg-base/85 border-b border-line pt-safe">
    <div class="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 lg:h-16 flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 lg:gap-5 min-w-0 flex-1">
        <!-- 桌面端保持原有顺序：ThemeToggle + 返回按钮 -->
        <div class="hidden lg:block shrink-0">
          <ThemeToggle />
        </div>
        <button
          @click="emit('back')"
          class="flex items-center gap-1.5 p-2 -ml-1 rounded-md hover:bg-hovered text-ink-soft hover:text-ink transition-colors cursor-pointer group shrink-0 min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 justify-center"
          title="返回课程目录"
          aria-label="返回课程目录"
        >
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-5 h-5 lg:w-4 lg:h-4 group-hover:-translate-x-0.5 transition-transform">
            <path stroke-linecap="round" stroke-linejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
          </svg>
          <span class="text-xs font-bold hidden sm:inline text-ink-soft group-hover:text-ink">目录</span>
        </button>

        <!-- Divider -->
        <div class="hidden sm:block h-4 w-px bg-line-strong shrink-0"></div>

        <!-- Title Area：对齐首页字阶，英文课名采用 font-display 衬线；移动端单行省略防溢出 -->
        <div class="min-w-0 flex-1">
          <h1 class="flex items-center gap-1.5 lg:gap-2 leading-tight min-w-0">
            <template v-if="parsedTitle">
              <span class="px-2 lg:px-2.5 py-0.5 rounded-full text-[11px] lg:text-xs font-mono font-bold bg-hovered text-ink-soft border border-line align-middle shrink-0">
                {{ parsedTitle.label.replace('Lesson ', 'L') }}
              </span>
              <span class="font-display text-base sm:text-xl lg:text-2xl font-bold tracking-tight text-ink align-middle truncate">
                {{ parsedTitle.name }}
              </span>
            </template>
            <span v-else class="font-display text-base sm:text-xl lg:text-2xl font-bold tracking-tight text-ink align-middle truncate">
              {{ title }}
            </span>
          </h1>
          <p class="hidden lg:flex text-[11px] font-mono text-ink-soft items-center gap-1.5 mt-0.5">
            <span class="w-1.5 h-1.5 rounded-full bg-btn"></span>
            <span>{{ subtitle || 'New Concept English' }}</span>
          </p>
        </div>
      </div>

      <!-- Right Side Actions -->
      <div class="flex items-center gap-1.5 lg:gap-3 shrink-0">
        <!-- 离线缓存按钮（移动端专属显式入口，桌面端自动静默缓存） -->
        <button
          type="button"
          @click="emit('cacheOffline')"
          :disabled="cachingOffline"
          :title="offlineCached ? '本课已离线缓存（无网也可秒播）' : '缓存本课以便离线秒开'"
          aria-label="离线缓存本课"
          class="lg:hidden w-9 h-9 rounded-md flex items-center justify-center border transition-colors cursor-pointer"
          :class="offlineCached
            ? 'is-done'
            : 'bg-raised border-line text-ink-soft active:bg-hovered'"
        >
          <svg v-if="cachingOffline" class="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" />
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z" />
          </svg>
          <svg v-else-if="offlineCached" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.2" stroke="currentColor" class="w-4 h-4">
            <path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
          <svg v-else xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-4 h-4">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
          </svg>
        </button>

        <!-- 移动端主题切换 -->
        <div class="lg:hidden">
          <ThemeToggle />
        </div>

        <!-- Support Button (桌面端保留原样) -->
        <button
          @click="emit('supportClick')"
          class="hidden lg:flex items-center gap-2 px-3.5 py-1.5 rounded-md bg-raised border border-line hover:border-line-strong text-xs font-semibold text-ink-soft hover:text-ink transition-colors cursor-pointer"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="w-4 h-4 text-ink-mute">
            <path d="m11.645 20.91-.007-.003-.022-.012a15.247 15.247 0 0 1-.383-.218 25.18 25.18 0 0 1-4.244-3.17C4.688 15.36 2.25 12.174 2.25 8.25 2.25 5.322 4.714 3 7.688 3A5.5 5.5 0 0 1 12 5.052 5.5 5.5 0 0 1 16.313 3c2.973 0 5.437 2.322 5.437 5.25 0 3.925-2.438 7.111-4.739 9.256a25.175 25.175 0 0 1-4.244 3.17 15.247 15.247 0 0 1-.383.219l-.022.012-.007.004-.003.001a.752.752 0 0 1-.704 0l-.003-.001Z" />
          </svg>
          <span>Support</span>
        </button>

        <!-- Optional Badge -->
        <div v-if="badge" class="hidden sm:flex items-center gap-2 px-3 py-1 bg-hovered rounded-full border border-line">
          <div class="w-1.5 h-1.5 rounded-full bg-btn animate-pulse"></div>
          <span class="text-xs font-mono font-bold text-ink-soft uppercase tracking-wider">{{ badge }}</span>
        </div>
      </div>
    </div>
  </header>
</template>
