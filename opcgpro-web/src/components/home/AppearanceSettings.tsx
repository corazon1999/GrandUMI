"use client";

import { useId } from "react";
import { DEFAULT_DAY_ACCENT } from "@/store/appearance";
import { useSettingsStore } from "@/store/settingsStore";
import styles from "./Campaign.module.css";

const presets = [
  [DEFAULT_DAY_ACCENT, "经典紫"],
  ["#245d9a", "海蓝"],
  ["#176c56", "松绿"],
  ["#a53e60", "玫红"],
  ["#946122", "琥珀"],
] as const;

export default function AppearanceSettings({ className }: { className: string }) {
  const titleId = useId();
  const { appearanceMode, dayAccent, setAppearanceMode, setDayAccent } = useSettingsStore();

  return (
    <section className={`${className} rounded-md border border-outline bg-surface p-3`} aria-labelledby={titleId}>
      <h3 id={titleId} className="text-sm font-bold text-on-surface">界面外观</h3>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {([["day", "日间模式"], ["night", "夜间模式"]] as const).map(([mode, label]) => (
          <button key={mode} type="button" aria-pressed={appearanceMode === mode}
            className={styles.modeChoice} onClick={() => setAppearanceMode(mode)}>{label}</button>
        ))}
      </div>
      {appearanceMode === "day" && (
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold text-on-surface">日间主题色</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {presets.map(([color, label]) => (
              <button key={color} type="button" aria-pressed={dayAccent === color}
                aria-label={label} title={label} className={styles.swatch}
                style={{ backgroundColor: color }} onClick={() => setDayAccent(color)}>
                {dayAccent === color && <span aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
          <label className={styles.customColor}>
            <input type="color" value={dayAccent} onChange={(event) => setDayAccent(event.target.value)} />
            <span>自定义颜色</span>
            <span className="ml-auto font-mono" aria-hidden="true">{dayAccent.toUpperCase()}</span>
          </label>
        </fieldset>
      )}
    </section>
  );
}
