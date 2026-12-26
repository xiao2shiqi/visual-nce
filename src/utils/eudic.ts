/**
 * 查词：优先唤起本机欧路词典（eudic://），未安装时页面不会失焦，降级打开网页词典
 */
export const lookupEudic = (word: string) => {
  const w = word.replace(/’/g, "'").trim();
  if (!w) return;
  window.location.href = `eudic://dict/${encodeURIComponent(w)}`;
  setTimeout(() => {
    if (document.hasFocus()) {
      window.open(`https://dict.eudic.net/dicts/en/${encodeURIComponent(w)}`, '_blank');
    }
  }, 1200);
};
