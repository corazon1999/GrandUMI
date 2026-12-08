"use client";

import { useEffect, useId, useState } from "react";
import Modal from "@/components/ui/Modal";
import { TextField } from "@/components/ui/FormControls";
import { BTN_PRIMARY, BTN_SECONDARY, EMPTY } from "@/components/ui/SiteChrome";

/** 昵称长度上限：沿用原行内编辑的 maxLength，服务端按同一口径校验。 */
const NICKNAME_MAX = 16;

/**
 * 参考稿 26 · 更改昵称（520px）。
 * 当前昵称只读展示 + 新昵称输入与字数提示 + 修改规则/冷却期说明都收进弹窗；
 * 提交仍交给调用方的 HomeRequest.updateProfile，这里只负责输入层校验。
 */
export default function NicknameModal({
  open,
  onClose,
  currentName,
  canChangeDisplayName,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  currentName: string;
  canChangeDisplayName: boolean;
  onConfirm: (nickname: string) => void;
}) {
  const formId = useId();
  const inputId = useId();
  const [draft, setDraft] = useState(currentName);
  const [error, setError] = useState("");

  // 每次打开都从当前昵称重新起草，避免上一次未提交的输入残留到下次改名。
  useEffect(() => {
    if (!open) return;
    setDraft(currentName);
    setError("");
  }, [open, currentName]);

  const submit = () => {
    const nickname = draft.trim();
    if (!nickname) {
      setError("请输入新昵称");
      return;
    }
    if (nickname === currentName) {
      onClose();
      return;
    }
    onConfirm(nickname);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="PROFILE · NICKNAME"
      title="更改昵称"
      size="w520"
      mobileSheet
      footer={
        <>
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>取消</button>
          <button type="submit" form={formId} className={BTN_PRIMARY}>确认修改</button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-6"
      >
        <div className="flex items-center justify-between gap-3 border-b border-outline pb-4">
          <span className="text-label-sm text-on-surface-muted">当前昵称</span>
          <span className="truncate font-mono text-mono-md text-on-surface">{currentName || EMPTY}</span>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={inputId} className="text-label-sm text-on-surface-muted">新昵称</label>
            <span aria-live="polite" className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
              {draft.length} / {NICKNAME_MAX}
            </span>
          </div>
          <TextField
            id={inputId}
            value={draft}
            maxLength={NICKNAME_MAX}
            placeholder="请输入新昵称"
            aria-label="玩家昵称"
            invalid={Boolean(error)}
            onChange={(event) => {
              setDraft(event.target.value);
              setError("");
            }}
          />
          {error && <span role="alert" className="text-label-sm text-error">{error}</span>}
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-label-sm text-on-surface-muted">修改规则</p>
          <p className="text-body-sm text-on-surface">昵称长度为 1–{NICKNAME_MAX} 个字符，不支持重复昵称与违规词。</p>
          <p className={"text-body-sm " + (canChangeDisplayName ? "text-warning" : "text-on-surface-muted")}>
            {canChangeDisplayName
              ? "改名为一次性操作，确认后无法再次修改，请谨慎填写。"
              : "当前账号已使用改名机会，无法再次更改。"}
          </p>
        </div>
      </form>
    </Modal>
  );
}
