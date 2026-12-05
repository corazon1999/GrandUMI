// 官方确认可在当前标准环境继续使用的角标 1 卡。保留原始角标，同时在图鉴默认可见。
export const STANDARD_LEGAL_SUBSCRIPT_ONE_CARDS = new Set([
  "OP01-016",
  "OP01-039",
  "OP01-055",
  "OP01-120",
  "OP02-005",
  "OP02-013",
  "OP02-068",
  "OP03-008",
  "OP03-025",
  "OP03-044",
  "OP03-048",
  "OP03-072",
  "OP03-097",
  "OP04-016",
  "OP04-077",
  "OP04-083",
  "OP04-096",
  "ST01-011",
  "ST02-007",
  "ST06-008",
]);

/** @param {{ number: string, subscript?: number | string }} card */
export function isSubscriptOneHiddenByDefault(card) {
  const subscript = Number(String(card.subscript ?? "").normalize("NFKC"));
  return subscript === 1 && !STANDARD_LEGAL_SUBSCRIPT_ONE_CARDS.has(card.number);
}

// 卡集按发售时间从旧到新排列。
const setReleaseOrder = [
  "OP01", "ST01", "ST02", "ST03", "ST04", "ST05", "ST06",
  "OP02", "ST07", "ST08", "ST09", "EB01",
  "OP03", "ST10", "OP04", "EB02", "ST11", "ST12",
  "OP05", "ST13", "ST14", "OP06", "EB03",
  "OP07", "ST15", "ST16", "ST17", "OP08", "ST18", "ST19", "ST20",
  "OP09", "ST21", "PRB01", "OP10", "ST22", "ST23", "ST24", "ST25", "ST26",
  "OP11", "EB04", "OP12", "ST27", "ST28", "OP13", "PRB02",
  "OP14", "ST29", "ST30", "OP15", "OP16", "ST31", "ST32", "ST33", "ST34", "ST35", "ST36",
  "OP17", "EB05", "OP18", "ST37", "ST38", "EB06", "P",
];
const setReleaseRanks = new Map(setReleaseOrder.map((set, index) => [set, index + 1]));

/** @param {string} set */
export function cardSetReleaseRank(set) {
  return setReleaseRanks.get(set) ?? 0;
}
