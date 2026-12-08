"use client";

import { Gem, Layers } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { SelectField } from "@/components/ui/FormControls";
import type { ReactNode } from "react";

/**
 * 大厅规则弹窗与共用行构件。
 *
 * 覆盖参考稿 42 匹配规则（680）/ 44 好友房规则（640）/ 45 AI 对战说明（620），
 * 43 观战设置（600）在 SpectateSettingsPanel 里复用同一批行构件。
 * 头部统一走 Modal 的 eyebrow + title 三段式，动作按钮放 footer，
 * 与既有 41 最强使用者规则弹窗保持同一套尺度。
 */

/* ── 共用构件 ───────────────────────────────────────────── */

/** 参考稿 footer 动作为 32~40px 高，触屏上偏小；统一抬到 44px 命中区。 */
export const RULE_PRIMARY =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[8px] bg-primary px-5 text-label-md text-on-primary shadow-sm transition-colors " +
  "hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-55";

export const RULE_SECONDARY =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[8px] border border-outline bg-surface px-4 text-label-md text-on-surface shadow-sm transition-colors " +
  "hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-55";

/** 分段按钮（赛制、先手、难度）的统一外观，靠 aria-pressed 切换选中态。 */
export const RULE_SEGMENT =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[8px] border border-outline text-label-md text-on-surface " +
  "transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-primary " +
  "aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary " +
  "disabled:cursor-not-allowed disabled:opacity-55";

/** 原生复选框统一样式，供三处规则弹窗复用。 */
export const RULE_CHECKBOX =
  "size-5 shrink-0 cursor-pointer rounded-[4px] border border-outline-strong accent-primary " +
  "focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-55";

/** 协议尚无对应字段的统一提示语，避免让玩家以为保存后会生效。 */
export const RULE_UNAVAILABLE = "暂未开放";

/** 弹窗内的小节标题。 */
export function RuleHeading({ children }: { children: ReactNode }) {
  return <span className="text-label-sm text-on-surface-muted">{children}</span>;
}

/** 键值行：标签在左、取值在右，行间细分割线，对齐参考稿的 divide-y 行。 */
export function RuleRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-outline py-3.5 last:border-b-0">
      <span className="shrink-0 text-label-md text-on-surface">{label}</span>
      <span className="min-w-0 text-right text-body-sm text-on-surface-muted">{children}</span>
    </div>
  );
}

/**
 * 参考稿存在、但协议没有对应字段的选项：渲染真正的 disabled 原生控件占位，
 * 保持与其它表单相同的 8px 圆角框体，并在下方标注暂未开放。
 */
export function RuleDisabledSelect({ label, hint = RULE_UNAVAILABLE }: { label: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <RuleHeading>{label}</RuleHeading>
      <SelectField disabled value="" onChange={() => {}} aria-label={label}>
        <option value="">—</option>
      </SelectField>
      <span className="text-label-sm text-on-surface-muted">{hint}</span>
    </div>
  );
}

/** 带说明文字的可交互开关行（左侧标题 + 说明，右侧控件）。 */
export function RuleToggleRow({
  label,
  description,
  control,
}: {
  label: string;
  description?: string;
  control: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 border-b border-outline py-3.5 last:border-b-0">
      <span className="min-w-0">
        <span className="block text-label-md text-on-surface">{label}</span>
        {description && <span className="mt-0.5 block text-body-sm text-on-surface-muted">{description}</span>}
      </span>
      <span className="shrink-0">{control}</span>
    </label>
  );
}

/* ── 42 匹配规则 ────────────────────────────────────────── */

export function MatchRuleModal({
  open,
  onClose,
  onConfirm,
  canStart,
  queueLabel,
  poolRule,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  canStart: boolean;
  queueLabel: string;
  poolRule: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="BATTLE LOBBY · MATCH RULES"
      title="匹配规则"
      subtitle={queueLabel}
      size="w680"
      mobileSheet
      footer={
        <>
          <button type="button" onClick={onClose} className={RULE_SECONDARY}>关闭</button>
          <button type="button" onClick={onConfirm} disabled={!canStart} className={RULE_PRIMARY}>开始匹配</button>
        </>
      }
    >
      <div className="flex flex-col">
        <RuleRow label="匹配方式">按模式队列自动撮合双人对局（BO1）</RuleRow>
        <RuleRow label="段位区间">—</RuleRow>
        <div className="flex items-start justify-between gap-4 border-b border-outline py-3.5">
          <span className="shrink-0 text-label-md text-on-surface">卡池与禁限</span>
          <span data-matchmaking-rules className="min-w-0 text-right text-body-sm text-on-surface-muted">{poolRule}</span>
        </div>
        <RuleRow label="等待与取消">匹配成功前可随时取消，无惩罚</RuleRow>
        <RuleRow label="断线处理">支持短时重连，超时将自动判负</RuleRow>
        <RuleRow label="掉分规则">—</RuleRow>
      </div>
    </Modal>
  );
}

/* ── 45 AI 对战说明 ─────────────────────────────────────── */

export function AiRuleModal({
  open,
  onClose,
  onConfirm,
  canStart,
  goFirst,
  onGoFirstChange,
  deckName,
  modelNote,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  canStart: boolean;
  goFirst: boolean;
  onGoFirstChange: (next: boolean) => void;
  deckName?: string;
  /** 模型边界说明由调用方提供，保持既有文案口径单一来源。 */
  modelNote: string;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="BATTLE LOBBY · AI GUIDE"
      title="AI 对战说明"
      subtitle="（实验）· synthetic"
      size="w620"
      mobileSheet
      footer={
        <>
          <button type="button" onClick={onClose} className={RULE_SECONDARY}>关闭</button>
          <button type="button" onClick={onConfirm} disabled={!canStart} className={RULE_PRIMARY}>开始 AI 对战</button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <RuleHeading>AI 难度选择</RuleHeading>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="AI 难度">
            <button type="button" disabled aria-pressed={false} className={RULE_SEGMENT + " bg-primary text-on-primary"}>简单</button>
            <button type="button" disabled aria-pressed className={RULE_SEGMENT + " bg-primary text-on-primary"}>普通</button>
            <button type="button" disabled aria-pressed={false} className={RULE_SEGMENT}>困难</button>
          </div>
          <span className="text-label-sm text-on-surface-muted">难度分级暂未开放，当前固定为普通</span>
        </div>

        <div className="flex flex-col gap-2 border-t border-outline pt-4">
          <RuleHeading>模式说明</RuleHeading>
          <ul className="flex flex-col gap-2 text-body-sm leading-6 text-on-surface">
            <li className="flex items-start gap-2.5"><span aria-hidden="true" className="select-none text-on-surface-muted">—</span><span>练习用途：用于测试卡组展开节奏与起手曲线</span></li>
            <li className="flex items-start gap-2.5"><span aria-hidden="true" className="select-none text-on-surface-muted">—</span><span>不计排位：对局胜负不计入天梯积分与胜率榜</span></li>
            <li className="flex items-start gap-2.5"><span aria-hidden="true" className="select-none text-on-surface-muted">—</span><span>可随时退出：练习过程中可随时中止并重新开局</span></li>
            <li className="flex items-start gap-2.5"><span aria-hidden="true" className="select-none text-on-surface-muted">—</span><span>{modelNote}</span></li>
          </ul>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-outline pt-4">
          <RuleHeading>出战卡组</RuleHeading>
          <p className="text-body-md text-on-surface">{deckName ?? "还没有选择卡组"}</p>
        </div>

        <div className="flex flex-col gap-2 border-t border-outline pt-4">
          <RuleHeading>选择顺序</RuleHeading>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onGoFirstChange(true)} aria-pressed={goFirst} className={RULE_SEGMENT}>先手</button>
            <button type="button" onClick={() => onGoFirstChange(false)} aria-pressed={!goFirst} className={RULE_SEGMENT}>后手</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ── 44 好友房规则 ──────────────────────────────────────── */

export function FriendRoomRuleModal({
  open,
  onClose,
  onCreate,
  canStart,
  hexMode,
  onHexModeChange,
  roomCodeLabel,
  modeNote,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: () => void;
  canStart: boolean;
  hexMode: boolean;
  onHexModeChange: (next: boolean) => void;
  roomCodeLabel: string;
  /** 玩法说明由调用方提供，保证「加入房间沿用房主玩法」的文案单一来源。 */
  modeNote: string;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="BATTLE LOBBY · ROOM RULES"
      title="好友房规则"
      subtitle={roomCodeLabel}
      size="w640"
      mobileSheet
      footer={
        <>
          <button type="button" onClick={onClose} className={RULE_SECONDARY}>取消</button>
          <button type="button" onClick={onCreate} disabled={!canStart} className={RULE_PRIMARY}>创建房间</button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <RuleHeading>赛制</RuleHeading>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="好友房玩法">
            <button type="button" onClick={() => onHexModeChange(false)} aria-pressed={!hexMode} className={RULE_SEGMENT}>
              <Layers size={16} aria-hidden="true" /> 普通模式
            </button>
            <button type="button" onClick={() => onHexModeChange(true)} aria-pressed={hexMode} className={RULE_SEGMENT}>
              <Gem size={16} aria-hidden="true" /> 海克斯模式
            </button>
          </div>
          <span className="text-label-sm leading-5 text-on-surface-muted">{modeNote}</span>
        </div>

        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-4 border-b border-outline py-3.5">
            <span className="text-label-md text-on-surface">回合时限</span>
            <span className="text-body-sm text-on-surface-muted">— {RULE_UNAVAILABLE}</span>
          </div>
          <div className="flex items-center justify-between gap-4 border-b border-outline py-3.5">
            <span className="text-label-md text-on-surface">先手选择</span>
            <span className="text-body-sm text-on-surface-muted">随机猜拳决定</span>
          </div>
          <label className="flex cursor-not-allowed items-center justify-between gap-4 border-b border-outline py-3.5">
            <span className="text-label-md text-on-surface-muted">允许观战</span>
            <input type="checkbox" checked disabled className={RULE_CHECKBOX} />
          </label>
          <label className="flex cursor-not-allowed items-center justify-between gap-4 border-b border-outline py-3.5">
            <span className="text-label-md text-on-surface-muted">密码房（仅凭房间密码加入）</span>
            <input type="checkbox" disabled className={RULE_CHECKBOX} />
          </label>
          <span className="pt-2 text-label-sm text-on-surface-muted">房间选项暂未开放，创建后使用默认规则</span>
        </div>
      </div>
    </Modal>
  );
}
