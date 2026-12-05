import type { PromptSnapshot } from "../types/net";

export function promptSelectionRules(prompt: Pick<PromptSnapshot, "minChoose" | "allowZero" | "ordered" | "text" | "extra">) {
  // 少数旧牌效已在 extra 中标记顺序，其余旧快照沿用当时的展示语义。
  return {
    allowZero: prompt.allowZero ?? prompt.minChoose === 0,
    ordered: prompt.ordered ?? (prompt.extra?.ordered === true || prompt.text?.includes("自选顺序") === true),
  };
}
