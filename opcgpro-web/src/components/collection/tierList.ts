export interface Tier { label: string; cards: string[] }
export interface TierList { title: string; rows: Tier[] }

export const MAX_ROWS = 12;
export const MAX_CARDS = 200;
export const TINTS = ["#ff987e", "#ffc480", "#ffe589", "#ace5c8", "#99cdf1", "#c9baff"];

export function freshList(): TierList {
  return { title: "我的强度榜", rows: ["S", "A", "B", "C", "D"].map(label => ({ label, cards: [] })) };
}

/** 先移除旧位置，再按目标卡号插入，同档向后移动也不会偏一格。目标为 -1 时退回候选区。 */
export function moveCard(list: TierList, code: string, row: number, before?: string): TierList {
  if (code === before || (row !== -1 && !list.rows[row])) return list;
  const rows = list.rows.map(r => ({ ...r, cards: r.cards.filter(id => id !== code) }));
  if (row !== -1) {
    if (rows.reduce((n, r) => n + r.cards.length, 0) >= MAX_CARDS) return list;
    const cards = rows[row].cards;
    const index = before ? cards.indexOf(before) : -1;
    cards.splice(index < 0 ? cards.length : index, 0, code);
  }
  return { ...list, rows };
}

export function moveRow(list: TierList, index: number, target: number) {
  if (!list.rows[index] || !list.rows[target]) return list;
  const rows = [...list.rows];
  rows.splice(target, 0, ...rows.splice(index, 1));
  return { ...list, rows };
}

// v1 的前缀顺序固定。使用卡号本身编码，卡池新增或重排序不会让旧分享指向另一张卡。
const PREFIXES = ["OP", "ST", "EB", "PRB", "P"];
function compact(code: string) {
  const match = /^(OP|ST|EB|PRB|P)(\d{2})?-(\d{3})$/.exec(code);
  if (!match || (match[1] === "P") === !!match[2]) throw new Error("该卡号暂不支持分享");
  const serial = PREFIXES.indexOf(match[1]) * 100000 + Number(match[2] ?? 0) * 1000 + Number(match[3]);
  return serial.toString(36).padStart(4, "0");
}

function restore(id: string) {
  const n = parseInt(id, 36);
  const prefix = PREFIXES[Math.floor(n / 100000)];
  const set = prefix === "P" ? "" : String(Math.floor(n / 1000) % 100).padStart(2, "0");
  const code = prefix + set + "-" + String(n % 1000).padStart(3, "0");
  if (compact(code) !== id) throw new Error("无效卡号");
  return code;
}

export function encodeList(list: TierList) {
  const raw = JSON.stringify([list.title, ...list.rows.map(r => [r.label, r.cards.map(compact).join("")])]);
  const bytes = new TextEncoder().encode(raw);
  return "v1." + btoa(String.fromCharCode(...bytes)).replaceAll("/", "_").replaceAll("+", "-").replace(/=+$/, "");
}

export function decodeList(token: string, available: ReadonlyMap<string, unknown>): TierList | null {
  if (token.length > 2200 || !/^v1\.[\w-]+$/.test(token)) return null;
  try {
    const binary = atob(token.slice(3).replaceAll("_", "/").replaceAll("-", "+"));
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
    const values = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(values) || values.length < 2 || values.length > MAX_ROWS + 1) return null;
    const [title, ...items] = values;
    if (typeof title !== "string" || title.length > 32) return null;
    const rows: Tier[] = [];
    const used = new Set<string>();
    for (const item of items) {
      if (!Array.isArray(item) || item.length !== 2) return null;
      const [label, ids] = item;
      if (typeof label !== "string" || label.length > 10 || typeof ids !== "string" || !/^(?:[a-z0-9]{4})*$/.test(ids)) return null;
      const cards: string[] = [];
      for (let i = 0; i < ids.length; i += 4) {
        const code = restore(ids.slice(i, i + 4));
        if (!available.has(code) || used.has(code) || used.size >= MAX_CARDS) return null;
        used.add(code);
        cards.push(code);
      }
      rows.push({ label, cards });
    }
    return { title, rows };
  } catch { return null; }
}

export function shareLink(current: string, list: TierList) {
  const url = new URL(current);
  url.search = "?view=stats&tab=tiers";
  url.hash = "";
  url.searchParams.set("sub", encodeList(list));
  return url.href;
}
