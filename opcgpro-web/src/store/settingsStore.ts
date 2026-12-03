import { DEFAULT_DAY_ACCENT, SETTINGS_KEY, validDayAccent, type AppearanceMode } from "./appearance";
import { create } from "zustand";
import { NetManager } from "@/net/NetManager";

/**
 * 全局玩家设置（持久化到 localStorage）
 *
 * 当前包含：
 *   - alwaysPromptOnLifeReveal: 防触发信息泄露
 *     开启后每张生命牌加入手牌都弹"是否发动触发"窗口（即使没有触发），
 *     对手只能看到"对方正在选择"，无法通过弹窗时机推断生命牌内容
 *   - cardSize: 卡牌显示大小
 *   - animationSpeed: 对局动画速度
 *   - visualEffectsEnabled: 动态特效总开关，默认开启
 *   - confirmAttachDon: 贴咚前是否需要二次确认
 *   - hideOpponentCardBack: 是否将当前主视角看到的敌方卡背统一显示为经典款
 */

// 本次止损只迁移一次；迁移后玩家再次关闭特效，刷新时仍尊重其选择。
const VISUAL_EFFECTS_DEFAULTS_VERSION = 1;

export type CardSizePreference = "auto" | "sm" | "md" | "lg";
export type AnimationSpeed = "off" | "fast" | "standard";

interface Settings {
  appearanceMode: AppearanceMode;
  dayAccent: string;
  visualEffectsEnabled: boolean;
  visualEffectsOverrideReducedMotion: boolean;
  alwaysPromptOnLifeReveal: boolean;
  cardSize: CardSizePreference;
  animationSpeed: AnimationSpeed;
  confirmAttachDon: boolean;
  hideOpponentCardBack: boolean;
}

const defaults: Settings = {
  appearanceMode: "day",
  dayAccent: DEFAULT_DAY_ACCENT,
  visualEffectsEnabled: true,
  visualEffectsOverrideReducedMotion: false,
  alwaysPromptOnLifeReveal: false,
  cardSize: "auto",
  animationSpeed: "standard",
  confirmAttachDon: false,
  hideOpponentCardBack: false,
};

function loadFromStorage(): Settings {
  if (typeof window === "undefined") return defaults;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Settings> & { visualEffectsDefaultsVersion?: number };
    const migrated = parsed.visualEffectsDefaultsVersion === VISUAL_EFFECTS_DEFAULTS_VERSION;
    const savedSpeed = ["off", "fast", "standard"].includes(parsed.animationSpeed ?? "")
      ? parsed.animationSpeed as AnimationSpeed
      : defaults.animationSpeed;
    return {
      appearanceMode: parsed.appearanceMode === "night" ? "night" : "day",
      dayAccent: validDayAccent(parsed.dayAccent) ? parsed.dayAccent.toLowerCase() : DEFAULT_DAY_ACCENT,
      // 包括已保存 false 的旧浏览器也恢复开启，防止旧默认值让止损更新失效。
      visualEffectsEnabled: migrated && typeof parsed.visualEffectsEnabled === "boolean"
        ? parsed.visualEffectsEnabled
        : true,
      visualEffectsOverrideReducedMotion: parsed.visualEffectsOverrideReducedMotion === true,
      alwaysPromptOnLifeReveal: typeof parsed.alwaysPromptOnLifeReveal === "boolean"
        ? parsed.alwaysPromptOnLifeReveal
        : defaults.alwaysPromptOnLifeReveal,
      cardSize: ["auto", "sm", "md", "lg"].includes(parsed.cardSize ?? "")
        ? parsed.cardSize as CardSizePreference
        : defaults.cardSize,
      animationSpeed: !migrated && savedSpeed === "off" ? "standard" : savedSpeed,
      confirmAttachDon: typeof parsed.confirmAttachDon === "boolean"
        ? parsed.confirmAttachDon
        : defaults.confirmAttachDon,
      hideOpponentCardBack: typeof parsed.hideOpponentCardBack === "boolean"
        ? parsed.hideOpponentCardBack
        : defaults.hideOpponentCardBack,
    };
  } catch { return defaults; }
}

function saveToStorage(s: Settings) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...s, visualEffectsDefaultsVersion: VISUAL_EFFECTS_DEFAULTS_VERSION }));
  } catch { /* 存储不可用时仍在当前页面应用设置。 */ }
}

interface SettingsStore extends Settings {
  setAppearanceMode: (mode: AppearanceMode) => void;
  setDayAccent: (color: string) => void;
  setVisualEffectsEnabled: (enabled: boolean) => void;
  toggleAlwaysPromptOnLifeReveal: () => void;
  setAlwaysPromptOnLifeReveal: (v: boolean) => void;
  setCardSize: (v: CardSizePreference) => void;
  setAnimationSpeed: (v: AnimationSpeed) => void;
  setConfirmAttachDon: (v: boolean) => void;
  setHideOpponentCardBack: (v: boolean) => void;
}

function persistCurrent() {
  const {
    appearanceMode,
    dayAccent,
    visualEffectsEnabled,
    visualEffectsOverrideReducedMotion,
    alwaysPromptOnLifeReveal,
    cardSize,
    animationSpeed,
    confirmAttachDon,
    hideOpponentCardBack,
  } = useSettingsStore.getState();
  saveToStorage({
    appearanceMode,
    dayAccent,
    visualEffectsEnabled,
    visualEffectsOverrideReducedMotion,
    alwaysPromptOnLifeReveal,
    cardSize,
    animationSpeed,
    confirmAttachDon,
    hideOpponentCardBack,
  });
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  ...loadFromStorage(),

  setAppearanceMode: (appearanceMode) => {
    set({ appearanceMode });
    persistCurrent();
  },
  setDayAccent: (color) => {
    if (!validDayAccent(color)) return;
    set({ dayAccent: color.toLowerCase() });
    persistCurrent();
  },

  setVisualEffectsEnabled: (enabled) => {
    set({
      visualEffectsEnabled: enabled,
      // 首次访问仍遵循系统；玩家主动开启后，以当前浏览器保存的明确选择为准。
      visualEffectsOverrideReducedMotion: enabled,
      ...(enabled && get().animationSpeed === "off" ? { animationSpeed: "standard" as const } : {}),
    });
    persistCurrent();
  },

  toggleAlwaysPromptOnLifeReveal: () => {
    const next = !get().alwaysPromptOnLifeReveal;
    set({ alwaysPromptOnLifeReveal: next });
    persistCurrent();
    syncToServer();
  },

  setAlwaysPromptOnLifeReveal: (v) => {
    set({ alwaysPromptOnLifeReveal: v });
    persistCurrent();
    syncToServer();
  },

  setCardSize: (v) => {
    set({ cardSize: v });
    persistCurrent();
  },

  setAnimationSpeed: (v) => {
    set({ animationSpeed: v });
    persistCurrent();
  },

  setConfirmAttachDon: (v) => {
    set({ confirmAttachDon: v });
    persistCurrent();
  },

  setHideOpponentCardBack: (v) => {
    set({ hideOpponentCardBack: v });
    persistCurrent();
  },
}));

/** 保留玩家选择的速度；关闭总开关时，所有对局演出统一走静态流程。 */
export function useAnimationSpeed(): AnimationSpeed {
  return useSettingsStore((state) => state.visualEffectsEnabled ? state.animationSpeed : "off");
}

export function animationDuration(standardMs: number, speed: AnimationSpeed) {
  if (speed === "off") return 0;
  return speed === "fast" ? Math.max(1, Math.round(standardMs * 0.45)) : standardMs;
}

/// 把当前设置上报给服务端，影响生命牌触发流程
export function syncToServer() {
  const s = useSettingsStore.getState();
  NetManager.send({
    proto: "MsgUpdateSettings",
    alwaysPromptOnLifeReveal: s.alwaysPromptOnLifeReveal,
  } as never);
}
