import type { PromptSnapshot } from "../types/net";

// 放弃和按默认顺序结算有各自的按钮。只有没有可选项的纯查看提示允许直接确认零张。
export function canConfirmCardSelection(
  prompt: Pick<PromptSnapshot, "minChoose" | "maxChoose">,
  count: number, available: number, allowZero: boolean,
) {
  if (count === 0) return allowZero && (available === 0 || prompt.maxChoose === 0);
  return count >= prompt.minChoose && count <= prompt.maxChoose && count <= available;
}

export function promptSelectionRules(prompt: Pick<PromptSnapshot, "minChoose" | "allowZero" | "ordered" | "text" | "extra">) {
  // 少数旧牌效已在 extra 中标记顺序，其余旧快照沿用当时的展示语义。
  return {
    allowZero: prompt.allowZero ?? prompt.minChoose === 0,
    ordered: prompt.ordered ?? (prompt.extra?.ordered === true || prompt.text?.includes("自选顺序") === true),
  };
}
