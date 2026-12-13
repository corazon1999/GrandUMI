export const DON_NAMES = ["原点", "赤潮", "极夜", "薄荷航线", "暮金", "珊瑚", "深海", "极光", "落日", "星轨"];
export const DON_KEY = "DON!!";
export const SAMPLE_LINEUP = "0123456789";
export type DonPreset = { name: string; lineup: string };

export function validLineup(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{10}$/.test(value);
}

export function donBinding(sprites?: Record<string, string>) {
  return /^\/don\/v1\/([0-9]{10})$/.exec(sprites?.[DON_KEY] ?? "")?.[1] ?? "";
}

export function updateBinding(sprites: Record<string, string>, lineup: string) {
  const updated = { ...sprites };
  if (lineup === "") delete updated[DON_KEY];
  else if (validLineup(lineup)) updated[DON_KEY] = "/don/v1/" + lineup;
  else throw new Error("咚卡套装无效");
  return updated;
}

export function setFace(lineup: string, index: number, id: string) {
  if (!validLineup(lineup) || !Number.isInteger(index) || index < 0 || index >= 10 || !/^\d$/.test(id))
    throw new Error("位置或外观无效");
  return lineup.slice(0, index) + id + lineup.slice(index + 1);
}

export function readPresets(raw: string | null): DonPreset[] {
  const presets = JSON.parse(raw ?? "[]");
  if (!Array.isArray(presets)) throw new Error("套装列表格式错误");
  return presets.filter(p => typeof p?.name === "string" && p.name.trim() && p.name.length <= 24 && validLineup(p.lineup));
}

export function donStorageKey(account: string) {
  return "grandumi:don:v1:" + (account ? "account:" + encodeURIComponent(account.toLowerCase()) : "guest");
}
