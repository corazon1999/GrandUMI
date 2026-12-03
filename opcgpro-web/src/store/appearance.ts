export const SETTINGS_KEY = "grandumi_settings";
export const DEFAULT_DAY_ACCENT = "#563879";
export type AppearanceMode = "day" | "night";

const hexColor = /^#[0-9a-f]{6}$/i;

export function validDayAccent(value: unknown): value is string {
  return typeof value === "string" && hexColor.test(value);
}

// 首屏绘制前恢复配色；根节点的样式也会传递到通过门户渲染的弹窗。
export const appearanceBootstrap = `try {
  const saved = JSON.parse(localStorage.getItem("${SETTINGS_KEY}")) || {};
  const root = document.documentElement;
  root.dataset.appearance = saved.appearanceMode === "night" ? "night" : "day";
  if (typeof saved.dayAccent === "string" && ${hexColor}.test(saved.dayAccent)) {
    root.style.setProperty("--day-accent", saved.dayAccent);
  }
} catch {}`;
