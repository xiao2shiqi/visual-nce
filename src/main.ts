import { createApp } from 'vue';
import './style.css';
import App from './App.vue';
import { registerServiceWorker, syncThemeColorMeta } from './utils/pwa';

createApp(App).mount('#app');

registerServiceWorker();
syncThemeColorMeta();

if (typeof window !== 'undefined' && window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    syncThemeColorMeta();
  });
}
