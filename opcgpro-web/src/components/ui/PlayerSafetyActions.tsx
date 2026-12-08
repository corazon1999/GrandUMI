"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { SelectField } from "@/components/ui/FormControls";
import Modal from "@/components/ui/Modal";
import { HomeRequest } from "@/net/HomeProtocol";
import type { PlayerReportCategory } from "@/types/net";
import { useLayoutQuarterTurn } from "./ResponsiveScope";

const REPORT_CATEGORIES: ReadonlyArray<{
  value: PlayerReportCategory;
  label: string;
  help: string;
}> = [
  {
    value: "harassment",
    label: "言语辱骂或不当信息",
    help: "侮辱、骚扰、威胁，或使用违规昵称与不当内容",
  },
  {
    value: "stalling",
    label: "恶意拖延或挂机",
    help: "反复耗尽操作时间、长时间无操作或故意消极对局",
  },
  {
    value: "cheating",
    label: "疑似作弊或利用漏洞",
    help: "异常获知隐藏信息、篡改对局，或故意利用漏洞获利",
  },
  {
    value: "spam",
    label: "刷屏、广告或引流",
    help: "重复发送无关内容、广告、群聊或外部平台引流信息",
  },
  {
    value: "other",
    label: "其他违规行为",
    help: "不属于以上分类，但确实影响公平对局或社区环境",
  },
];

function BlockPlayerIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19c.6-3.2 2.5-5 5.5-5 1.1 0 2 .2 2.8.7" strokeLinecap="round" />
      <circle cx="17" cy="16" r="4" />
      <path d="m14.2 18.8 5.6-5.6" strokeLinecap="round" />
    </svg>
  );
}

function ReportPlayerIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3 2.8 20h18.4L12 3Z" strokeLinejoin="round" />
      <path d="M12 9v5" strokeLinecap="round" />
      <path d="M12 17.5h.01" strokeLinecap="round" />
    </svg>
  );
}

export interface PlayerSafetyActionController {
  confirmBlock: boolean;
  block: () => boolean;
  cancelBlockConfirmation: () => void;
  openReport: () => void;
}

export default function PlayerSafetyActions({
  targetAccount,
  targetName,
  currentOpponent = false,
  compact = false,
  toolbar = false,
  showBlock = true,
  iconOnly = false,
  className,
  renderActions,
}: {
  targetAccount?: string;
  targetName: string;
  currentOpponent?: boolean;
  compact?: boolean;
  toolbar?: boolean;
  showBlock?: boolean;
  iconOnly?: boolean;
  className?: string;
  /** 允许对局“更多”菜单复用同一套屏蔽、举报状态与弹窗。 */
  renderActions?: (controller: PlayerSafetyActionController) => ReactNode;
}) {
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [category, setCategory] = useState<PlayerReportCategory>("harassment");
  const [description, setDescription] = useState("");
  const [submitError, setSubmitError] = useState("");
  const rotateQuarterTurn = useLayoutQuarterTurn();

  const selectedCategory = REPORT_CATEGORIES.find((item) => item.value === category) ?? REPORT_CATEGORIES[0];

  const block = () => {
    if (!confirmBlock) {
      setConfirmBlock(true);
      return false;
    }
    HomeRequest.blockPlayer(targetAccount, currentOpponent);
    setConfirmBlock(false);
    return true;
  };

  const openReport = () => {
    setSubmitError("");
    setReportOpen(true);
  };

  const report = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = description.trim();
    if (normalized.length < 2) {
      setSubmitError("请至少填写 2 个字，简单说明发生了什么");
      return;
    }
    if (!HomeRequest.reportPlayer(normalized, category, targetAccount, currentOpponent)) {
      setSubmitError("当前网络未连接，请重连后再提交");
      return;
    }
    setDescription("");
    setSubmitError("");
    setReportOpen(false);
  };

  const actionButtonSizeClass = toolbar
    ? "flex h-12 w-12 min-h-12 min-w-12 items-center justify-center p-0 shadow-lg backdrop-blur-md"
    : iconOnly
      ? "flex h-11 w-11 min-h-11 min-w-11 items-center justify-center p-0"
      : "min-h-12 min-w-12 px-2";

  return (
    <>
      {renderActions ? renderActions({
        confirmBlock,
        block,
        cancelBlockConfirmation: () => setConfirmBlock(false),
        openReport,
      }) : (
        <div
          className={toolbar
            ? "pointer-events-auto fixed z-[70] flex gap-2"
            : className ?? "flex flex-wrap justify-end gap-1"}
          style={toolbar
            ? {
                right: "calc(7.625rem + var(--layout-safe-right, env(safe-area-inset-right)))",
                top: "calc(0.625rem + var(--layout-safe-top, env(safe-area-inset-top)))",
              }
            : undefined}
          aria-label={`${targetName} 的安全操作`}
        >
          {showBlock && (
            <button
              type="button"
              onClick={block}
              onBlur={() => setConfirmBlock(false)}
              aria-label={confirmBlock ? `确认屏蔽玩家 ${targetName}` : `屏蔽玩家 ${targetName}`}
              title={confirmBlock ? "再次点击确认屏蔽" : "屏蔽玩家"}
              className={`${actionButtonSizeClass} rounded-[8px] border text-label-sm transition-colors duration-state-change ${confirmBlock ? "border-error bg-error/10 text-error" : "border-outline bg-surface text-on-surface-muted hover:border-error/40 hover:bg-error/5 hover:text-error"}`}
            >
              {toolbar || iconOnly ? <BlockPlayerIcon /> : confirmBlock ? "确认屏蔽" : compact ? "屏蔽" : "屏蔽玩家"}
            </button>
          )}
          <button
            type="button"
            onClick={openReport}
            className={`${actionButtonSizeClass} rounded-[8px] border border-warning/40 bg-surface text-label-sm text-warning transition-colors duration-state-change hover:bg-warning/10`}
            aria-label={`举报玩家 ${targetName}`}
            title="举报玩家"
          >
            {toolbar || iconOnly ? <ReportPlayerIcon /> : "举报"}
          </button>
        </div>
      )}

      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title={`举报 ${targetName}`}
        mobileSheet
        size={rotateQuarterTurn ? "xl" : "sm"}
      >
        <form className={rotateQuarterTurn ? "grid grid-cols-2 items-start gap-3" : "space-y-3"} onSubmit={report}>
          <div className="space-y-3">
            <p className="rounded-[8px] border border-primary/25 bg-primary-tint px-3 py-2 text-body-sm text-on-primary-container">
              系统会自动附带本局编号、回合、阶段、计时与最近局内聊天，帮助管理员核查；请勿填写账号密码等隐私信息。
            </p>
            <label className="block text-label-sm text-on-surface-muted">
              举报类型
              <SelectField
                aria-label="举报类型"
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value as PlayerReportCategory);
                  setSubmitError("");
                }}
                className="h-12 w-full px-0 text-base"
                wrapperClassName="mt-1"
              >
                {REPORT_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </SelectField>
              <span className="mt-1 block font-normal leading-5 text-on-surface-muted">{selectedCategory.help}</span>
            </label>
          </div>
          <div className="space-y-3">
            <label className="block text-label-sm text-on-surface-muted">
              具体说明
              <textarea
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setSubmitError("");
                }}
                minLength={2}
                maxLength={1000}
                rows={rotateQuarterTurn ? 2 : 4}
                required
                placeholder="例如：对手连续多个回合故意耗尽操作时间"
                className="mt-1 w-full resize-none rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0"
              />
              <span className="mt-1 flex justify-between gap-3 font-normal text-on-surface-muted">
                <span>请描述可核查的具体行为</span>
                <span className="tabular-nums">{description.length}/1000</span>
              </span>
            </label>
            {submitError && <p role="alert" className="text-body-md text-error">{submitError}</p>}
            <button
              type="submit"
              disabled={description.trim().length < 2}
              className="min-h-12 w-full rounded-[8px] bg-primary px-4 text-label-lg text-on-primary shadow-sm transition-colors duration-state-change hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
            >
              提交举报
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
