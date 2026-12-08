"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Eye, EyeOff, Globe, KeyRound, LockKeyhole, RefreshCw, Users } from "lucide-react";
import styles from "./Lobby.module.css";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import CopyCodeButton from "./CopyCodeButton";
import Modal from "@/components/ui/Modal";
import { RULE_PRIMARY, RULE_SECONDARY, RuleDisabledSelect, RuleHeading, RuleToggleRow } from "./LobbyRuleModals";
import type { SpectateMode } from "@/types/net";

const MODES = [
  { value: "open", label: "所有人", icon: Globe },
  { value: "friends", label: "仅好友", icon: Users },
  { value: "password", label: "凭密码", icon: KeyRound },
  { value: "closed", label: "关闭观战", icon: EyeOff },
] as const;

const STORAGE_KEY = "grandumi_spectate_settings";

/**
 * 大厅观战入口。
 *
 * 入口行保留 details/summary 的原生语义与键盘可达性，但不再就地展开：
 * 点击摘要行打开 600px 观战设置弹窗（参考屏 43），把权限、观战码、
 * 手牌开关和「暂未开放」的协议预留项集中到一处，避免撑长大厅正文。
 *
 * 弹窗通过 portal 挂到 body —— 大厅内容区是 container-type 容器，
 * 会成为 fixed 后代的包含块，直接内联渲染会让遮罩只覆盖大厅卡片。
 */
export default function SpectateSettingsPanel({ locked }: { locked: boolean }) {
  const connState = useNetStore((state) => state.connState);
  const mode = useNetStore((state) => state.spectateMode);
  const handsPublic = useNetStore((state) => state.spectatorHandsPublic);
  const spectateCode = useNetStore((state) => state.spectateCode);
  const current = MODES.find((item) => item.value === mode) ?? MODES[0];

  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  // 打开时的快照：设置是即时下发到服务端的，取消时按快照回滚。
  const [snapshot, setSnapshot] = useState<{ mode: SpectateMode; handsPublic: boolean } | null>(null);

  useEffect(() => setMounted(true), []);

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

  const openSettings = () => {
    setSnapshot({ mode, handsPublic });
    setOpen(true);
  };

  const cancelSettings = () => {
    if (snapshot && (snapshot.mode !== mode || snapshot.handsPublic !== handsPublic)) {
      update(snapshot.mode, snapshot.handsPublic);
    }
    setOpen(false);
  };

  return (
    // 捕获阶段拦下摘要点击：details 的就地展开被取消，改由弹窗承载完整设置。
    <div
      className="contents"
      onClickCapture={(event) => {
        if ((event.target as HTMLElement).closest("summary")) {
          event.preventDefault();
          if (!open) openSettings();
        }
      }}
    >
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
      </details>

      {mounted && createPortal(
        <Modal
          open={open}
          onClose={cancelSettings}
          eyebrow="BATTLE LOBBY · SPECTATE SETTINGS"
          title="观战设置"
          size="w600"
          mobileSheet
          footer={
            <>
              <button type="button" onClick={cancelSettings} className={RULE_SECONDARY}>取消</button>
              <button type="button" onClick={() => setOpen(false)} className={RULE_PRIMARY}>保存设置</button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <RuleHeading>观战权限</RuleHeading>
              <div className={styles.permissions} role="group" aria-label="观战权限">
                {MODES.map(({ value, label, icon: Icon }) => (
                  <button key={value} type="button" disabled={locked} aria-pressed={mode === value}
                    className={styles.permission}
                    onClick={() => update(value, handsPublic, value === "password" && mode !== "password")}>
                    <Icon size={16} aria-hidden="true" />{label}
                  </button>
                ))}
              </div>
              <span className="text-label-sm leading-5 text-on-surface-muted">开启后其他玩家可请求进入观战席；选择关闭观战后任何人都不能加入。</span>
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

            <div className="flex flex-col">
              <RuleToggleRow
                label="显示手牌"
                description="允许观战席查看双方当前手牌"
                control={
                  <input type="checkbox" role="switch" checked={handsPublic} disabled={locked}
                    className={styles.switch}
                    onChange={(event) => update(mode, event.currentTarget.checked)} />
                }
              />
              <RuleDisabledSelect label="观战延迟" />
              <RuleDisabledSelect label="观战人数上限" />
            </div>

            {locked && <p className="text-label-sm text-on-surface-muted">设置已锁定</p>}
          </div>
        </Modal>,
        document.body,
      )}
    </div>
  );
}
