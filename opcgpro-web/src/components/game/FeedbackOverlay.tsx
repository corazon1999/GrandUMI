"use client";

/**
 * FeedbackOverlay — 大厅与游戏内共用的反馈窗口
 *
 * 按 F 弹出/关闭。只附带白名单化的客户端网络与视口诊断；
 * 对局规则状态由服务端在房间串行队列中权威采集。
 */

import { useDialogFocus } from "@/components/ui/useDialogFocus";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import GameOverlayPortal from "@/components/ui/GameOverlayPortal";
import { NetManager } from "@/net/NetManager";
import { eventBus } from "@/net/eventBus";
import { useNetStore } from "@/store/netStore";
import { buildClientFeedbackEvidence } from "@/lib/feedbackEvidence";
import { installFeedbackShortcut } from "@/lib/feedbackShortcut.mjs";
import { useContentVersion } from "@/hooks/useCardArtVersion";
import type { FeedbackCategory, MsgBase, MsgBugReport } from "@/types/net";

const FeedbackCardPicker = dynamic(() => import("./FeedbackCardPicker"));

interface Props {
  context: "lobby" | "game";
  /** 外部入口每次递增该值即可打开反馈窗口；F 键仍可独立切换。 */
  openRequest?: number;
  /** 对局页可将入口统一收进“更多”；大厅保持默认入口行为。 */
  showTrigger?: boolean;
  /** 从云回放进入时，由服务端再次校验参与者身份后关联反馈。 */
  replayId?: string | null;
}

type SubmitState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "ok" }
  | { kind: "fail"; error?: string };

const CATEGORY_CONFIG: Record<
  FeedbackCategory,
  { tab: string; label: string; placeholder: string }
> = {
  bug: {
    tab: "提交 Bug",
    label: "问题描述",
    placeholder: "描述触发 Bug 的操作、实际现象和期望结果；提及卡牌时请勿使用俗称，必须使用卡牌编号（如 OP01-006）……提交时会自动附带当前对局信息。",
  },
  suggestion: {
    tab: "优化建议",
    label: "建议内容",
    placeholder: "描述你希望优化的功能、操作体验或界面效果……",
  },
};

export default function FeedbackOverlay({ context, openRequest, showTrigger = true, replayId }: Props) {
  const [open, setOpen] = useState(false);
  const contentVersion = useContentVersion();
  const [category, setCategory] = useState<FeedbackCategory>("bug");
  const [drafts, setDrafts] = useState<Record<FeedbackCategory, string>>({
    bug: "",
    suggestion: "",
  });
  const [submit, setSubmit] = useState<SubmitState>({ kind: "idle" });
  const textRef = useRef<HTMLTextAreaElement>(null);
  const dialogRef = useDialogFocus(open);
  const revision = useRef(0);
  const pending = useRef<{ category: FeedbackCategory; version: number; requestId: string; replayId?: string | null } | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  const lastOpenRequestRef = useRef(openRequest);
  const description = drafts[category];
  const config = CATEGORY_CONFIG[category];
  const title = context === "lobby" ? "问题反馈" : "游戏反馈（F）";
  const placeholder =
    category === "bug" && context === "lobby"
      ? "描述大厅中触发 Bug 的操作、实际现象和期望结果；提及卡牌时请勿使用俗称，必须使用卡牌编号（如 OP01-006）……提交时会自动附带当前页面信息。"
      : config.placeholder;

  // 捕获阶段接管 F，避免牌桌控件截断冒泡；输入区域内打字仍不触发。
  useEffect(() => installFeedbackShortcut(window, {
    onToggle: () => setOpen((visible) => !visible),
    onClose: () => setOpen(false),
  }), []);

  // 左侧栏等外部入口仅负责请求打开；首次挂载不自动弹窗。
  useEffect(() => {
    if (openRequest === undefined || openRequest === lastOpenRequestRef.current) return;
    lastOpenRequestRef.current = openRequest;
    setOpen(true);
  }, [openRequest]);

  // 打开时聚焦、重置提交状态。
  useEffect(() => {
    if (!open) return;

    setSubmit((current) => (current.kind === "sending" ? current : { kind: "idle" }));
    const timer = setTimeout(() => textRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [open]);

  // 订阅服务端回执。
  useEffect(() => {
    const handler = (msg: MsgBase) => {
      if (msg.proto !== "MsgBugReport") return;

      const response = msg as MsgBugReport;
      const sent = pending.current;
      if (!sent || (response.requestId && response.requestId !== sent.requestId)) return;
      window.clearTimeout(timeout.current);
      if (response.result) {
        if (revision.current === sent.version) {
          setDrafts((current) => ({ ...current, [sent.category]: "" }));
          setSubmit({ kind: "ok" });
        } else setSubmit({ kind: "idle" });
      } else {
        setSubmit({ kind: "fail", error: response.error });
      }
      pending.current = null;
    };

    eventBus.on("message", handler);
    return () => { window.clearTimeout(timeout.current); eventBus.off("message", handler); };
  }, []);

  function handleSubmit() {
    const trimmedDescription = description.trim();
    if (!trimmedDescription || submit.kind === "sending") return;

    const netState = useNetStore.getState();
    const clientEvidence = buildClientFeedbackEvidence(
      context,
      netState.connState,
      NetManager.getDiagnostics(),
    );

    setSubmit({ kind: "sending" });
    const prior = pending.current;
    const requestId = prior?.category === category && prior.version === revision.current && prior.replayId === replayId
      ? prior.requestId : (typeof crypto.randomUUID === "function" ? crypto.randomUUID()
        : "feedback-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
    pending.current = { category, version: revision.current, requestId, replayId };
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => {
      if (pending.current?.requestId === requestId) setSubmit({ kind: "fail", error: "回执超时，草稿已保留，可重新发送" });
    }, 15000);
    const sent = NetManager.send({
      proto: "MsgBugReport",
      category,
      description: trimmedDescription,
      clientEvidence,
      requestId,
      ...(replayId ? { replayId } : {}),
    } as MsgBugReport);

    if (!sent) {
      window.clearTimeout(timeout.current);
      setSubmit({ kind: "fail", error: "未连接服务器" });
    }
  }

  function editDraft(value: string) {
    revision.current++;
    setDrafts((current) => ({ ...current, [category]: value }));
    setSubmit(status => status.kind === "sending" ? status : { kind: "idle" });
  }

  function selectCategory(nextCategory: FeedbackCategory) {
    if (submit.kind === "sending") return;
    setCategory(nextCategory);
    setSubmit({ kind: "idle" });
    requestAnimationFrame(() => textRef.current?.focus());
  }

  return (
    <>
      {context === "game" && showTrigger && !open && (
        <GameOverlayPortal>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="pointer-events-auto fixed z-[90] flex h-12 min-w-12 items-center justify-center rounded-lg border border-amber-300/50 bg-slate-950/95 px-3 text-xs font-black text-amber-100 shadow-xl shadow-black/50 md:hidden"
            style={{
              right: "calc(6.75rem + var(--layout-safe-right, env(safe-area-inset-right)))",
              bottom: "calc(0.75rem + var(--layout-safe-bottom, env(safe-area-inset-bottom)))",
            }}
            data-replay-feedback
            aria-label="打开 Bug 和建议反馈（快捷键 F）"
          >
            F · 反馈
          </button>
        </GameOverlayPortal>
      )}
      <GameOverlayPortal>
        <AnimatePresence>
          {open && (
            <motion.div
              className="pointer-events-auto fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/50 px-[calc(1rem+var(--layout-safe-left,env(safe-area-inset-left)))] py-[calc(1rem+var(--layout-safe-top,env(safe-area-inset-top)))] [padding-bottom:calc(1rem+var(--layout-safe-bottom,env(safe-area-inset-bottom)))] [padding-right:calc(1rem+var(--layout-safe-right,env(safe-area-inset-right)))]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            >
              <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`max-h-full w-full max-w-md overflow-y-auto rounded-lg border bg-slate-950/95 p-4 shadow-2xl shadow-black/60 sm:p-5 ${
              category === "bug" ? "border-rose-400/40" : "border-sky-400/40"
            }`}
            initial={{ scale: 0.92, y: 16 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.92, y: 16 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-black text-white">{title}</h2>
              {contentVersion && <small className="select-all text-slate-400" title={contentVersion}>
                卡牌版本 {contentVersion.slice(0, contentVersion.startsWith("cc-") ? 15 : 19)}
              </small>}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="关闭弹窗"
                className="flex min-h-[52px] min-w-[52px] items-center justify-center rounded px-2 text-xs text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
              >
                关闭
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 rounded-md bg-slate-900 p-1" role="tablist">
              {(Object.keys(CATEGORY_CONFIG) as FeedbackCategory[]).map((item) => {
                const selected = item === category;
                return (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    disabled={submit.kind === "sending"}
                    onClick={() => selectCategory(item)}
                    className={`min-h-[52px] rounded px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-wait ${
                      selected
                        ? item === "bug"
                          ? "bg-rose-500 text-white"
                          : "bg-sky-500 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {CATEGORY_CONFIG[item].tab}
                  </button>
                );
              })}
            </div>

            {context === "game" && category === "bug" && (
              <FeedbackCardPicker
                draft={description}
                disabled={submit.kind === "sending"}
                replayId={replayId}
                onInsert={(value) => {
                  editDraft(value);
                  requestAnimationFrame(() => textRef.current?.focus());
                }}
              />
            )}
            <label className="block text-xs font-bold text-slate-300">{config.label}</label>
            <textarea
              ref={textRef}
              value={description}
              onChange={(event) => editDraft(event.target.value)}
              maxLength={4000}
              rows={5}
              placeholder={placeholder}
              className={`mt-1.5 w-full resize-none rounded border border-slate-600 bg-slate-900 px-2.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                category === "bug" ? "focus:border-rose-400" : "focus:border-sky-400"
              }`}
            />

            <div className="mt-1 text-right text-[10px] text-slate-500">
              {description.length}/4000
            </div>

            <div className="mt-2 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 text-[11px]">
                {submit.kind === "ok" && (
                  <span className="text-emerald-400">已提交并保存，感谢你的反馈</span>
                )}
                {submit.kind === "fail" && (
                  <span className="text-rose-400">
                    提交失败{submit.error ? `：${submit.error}` : ""}
                  </span>
                )}
                {submit.kind === "sending" && <span className="text-slate-400">提交中……</span>}
              </div>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!description.trim() || submit.kind === "sending"}
                className={`min-h-[52px] shrink-0 rounded px-4 py-1.5 text-sm font-bold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  category === "bug"
                    ? "bg-rose-500 hover:bg-rose-400"
                    : "bg-sky-500 hover:bg-sky-400"
                }`}
              >
                发送
              </button>
            </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </GameOverlayPortal>
    </>
  );
}
