"use client";

import { useEffect } from "react";
import { ChevronDown, Eye, EyeOff, Globe, KeyRound, LockKeyhole, RefreshCw, Users } from "lucide-react";
import styles from "./Lobby.module.css";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import CopyCodeButton from "./CopyCodeButton";
import type { SpectateMode } from "@/types/net";

const MODES = [
  { value: "open", label: "所有人", icon: Globe },
  { value: "friends", label: "仅好友", icon: Users },
  { value: "password", label: "凭密码", icon: KeyRound },
  { value: "closed", label: "关闭观战", icon: EyeOff },
] as const;

const STORAGE_KEY = "grandumi_spectate_settings";

export default function SpectateSettingsPanel({ locked }: { locked: boolean }) {
  const connState = useNetStore((state) => state.connState);
  const mode = useNetStore((state) => state.spectateMode);
  const handsPublic = useNetStore((state) => state.spectatorHandsPublic);
  const spectateCode = useNetStore((state) => state.spectateCode);
  const current = MODES.find((item) => item.value === mode) ?? MODES[0];

  useEffect(() => {
    if (connState !== "connected") return;
    let savedMode: SpectateMode = "open";
    let savedHandsPublic = false;
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as { mode?: string; handsPublic?: boolean };
      if (MODES.some((item) => item.value === parsed.mode)) savedMode = parsed.mode as SpectateMode;
      savedHandsPublic = parsed.handsPublic === true;
    } catch { /* 使用安全默认值 */ }
    HomeRequest.updateSpectateSettings(savedMode, savedHandsPublic);
  }, [connState]);

  const update = (nextMode: SpectateMode, nextHandsPublic: boolean, regenerateCode = false) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ mode: nextMode, handsPublic: nextHandsPublic }));
    } catch { /* 存储不可用时仍更新本局设置 */ }
    HomeRequest.updateSpectateSettings(nextMode, nextHandsPublic, regenerateCode);
  };

  return (
    <details className={styles.spectate} data-testid="spectate-settings">
      <summary className={styles.spectateSummary}>
        <Eye size={18} aria-hidden="true" />
        <strong>观战</strong>
        <span className={styles.spectateStatus}>
          {mode === "closed" ? "已关闭" : <>{current.label} · {handsPublic ? "手牌公开" : "手牌隐藏"}</>}
        </span>
        {locked && <LockKeyhole size={15} aria-label="设置已锁定" />}
        <ChevronDown className={styles.chevron} size={17} aria-hidden="true" />
      </summary>
      <div className={styles.spectateBody}>
        <div className={styles.permissions} role="group" aria-label="观战权限">
          {MODES.map(({ value, label, icon: Icon }) => (
            <button key={value} type="button" disabled={locked} aria-pressed={mode === value}
              className={styles.permission}
              onClick={() => update(value, handsPublic, value === "password" && mode !== "password")}>
              <Icon size={16} aria-hidden="true" />{label}
            </button>
          ))}
        </div>

        {mode === "password" && (
          <div className={styles.codeRow}>
            <span>本次观战码</span>
            <strong className="select-all font-mono tracking-widest">{spectateCode ?? "生成中…"}</strong>
            <CopyCodeButton code={spectateCode} label="复制观战码" />
            <button type="button" onClick={() => update(mode, handsPublic, true)} disabled={locked}
              className={styles.iconButton} aria-label="更换观战码" title="更换观战码">
              <RefreshCw size={17} aria-hidden="true" />
            </button>
          </div>
        )}

        {mode !== "closed" && (
          <label className={styles.handsToggle}>
            向观战者公开手牌
            <input type="checkbox" role="switch" checked={handsPublic} disabled={locked}
              onChange={(event) => update(mode, event.currentTarget.checked)} />
          </label>
        )}
        {locked && <p className="text-xs text-gray-500">设置已锁定</p>}
      </div>
    </details>
  );
}
