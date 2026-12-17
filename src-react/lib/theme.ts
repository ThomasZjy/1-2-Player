/** 主题名归一化与首帧标记。dark 是 Orbit 的深色基调，不是旧的经典暗色布局。 */
export type ThemeName = 'orbit' | 'dark' | 'maya' | 'light';

export function normalizeTheme(theme: string | null | undefined): ThemeName {
  return theme === 'dark' || theme === 'light' || theme === 'maya' ? theme : 'orbit';
}

/** 凡是走 Orbit 外壳（浅色或夜间）的主题，布局与尺寸都按 Orbit 处理。 */
export function isOrbitTheme(theme: string | null | undefined): boolean {
  const next = normalizeTheme(theme);
  return next === 'orbit' || next === 'dark';
}

/**
 * 应用到 DOM：夜间 = data-theme=orbit + data-tone=dark；浅色 Orbit 只有 theme；maya/light 保持旧主题。
 * 同时记录最近一次应用的主题，供 index.html 首帧内联脚本在 React 挂载前抢先着色，避免启动闪色。
 */
export function applyTheme(theme: string | null | undefined): ThemeName {
  const next = normalizeTheme(theme);
  const root = document.documentElement;
  if (next === 'dark') {
    root.dataset.theme = 'orbit';
    root.dataset.tone = 'dark';
  } else if (next === 'orbit') {
    root.dataset.theme = 'orbit';
    delete root.dataset.tone;
  } else {
    root.dataset.theme = next;
    delete root.dataset.tone;
  }
  try {
    window.localStorage.setItem('p12.appliedTheme', next);
  } catch {
    /* 隐私模式忽略 */
  }
  return next;
}

/** 顶栏太阳按钮：夜间 → 浅色 Orbit；浅色 Orbit / 旧浅色 / Maya 主题 → 夜间。当前生效主题由调用方从 DOM 读取，避免设置弹窗里改了主题但没保存时按钮判断落后。 */
export function nextToggleTheme(theme: string | null | undefined): ThemeName {
  return normalizeTheme(theme) === 'dark' ? 'orbit' : 'dark';
}
