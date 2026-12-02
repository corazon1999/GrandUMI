// 不受「同名卡 ≤ 4」限制的卡（卡面注明"规则上，可以将任意张数的此卡牌放入卡组"）。
// 与服务端 DeckValidator.UnlimitedCopyCards 保持一致；新增同类卡时两处同步登记。
export const UNLIMITED_COPY_CARDS = new Set<string>([
  "OP01-075", // 和平主义者
  "OP08-072", // 饼干士兵
  "OP16-042", // 因佩尔地狱的囚犯
  "OP18-093", // MMA
]);
