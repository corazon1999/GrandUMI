import type { TournamentDetail } from "@/types/tournament";

function leaderNumbers(value?: FormDataEntryValue) {
  return [...new Set(String(value ?? "").toUpperCase().split(/[\s,，、;；]+/).filter(Boolean))];
}

export function eventApplication(data: Record<string, FormDataEntryValue>) {
  const bannedLeaders = leaderNumbers(data.bannedLeaders);
  const allowedLeaders = leaderNumbers(data.allowedLeaders);
  const conflict = bannedLeaders.find(n => allowedLeaders.includes(n));
  if (conflict) throw new Error(`${conflict} 不能同时列入禁用和限定名单。`);
  const invalid = [...bannedLeaders, ...allowedLeaders].find(n => !/^[A-Z0-9]+-\d{3}$/.test(n));
  if (invalid) throw new Error(`请检查领航卡号 ${invalid}，例如 OP15-001。`);
  const entryCode = String(data.entryCode ?? "").trim();
  if (entryCode && (entryCode.length < 4 || entryCode.length > 64)) throw new Error("报名口令须为 4 至 64 个字符。");
  if (entryCode && data.clearEntryCode) throw new Error("更换和移除口令只能选择一项。");
  return { ...data, entryCode, bannedLeaders, allowedLeaders, clearEntryCode: !!data.clearEntryCode,
    hideLeaders: !!data.hideLeaders, autoStart: !!data.autoStart };
}

const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const escapeText = (text: string) => text.replace(/\\/g, "\\\\").replace(/\r\n?|\n/g, "\\n").replace(/[,;]/g, "\\$&");

// iCalendar 按 UTF-8 字节折行，保留多字节字符和续行起始空格。
function fold(line: string) {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let part = "", width = 0;
  for (const point of line) {
    const bytes = encoder.encode(point).length;
    if (width + bytes > 75) {
      lines.push(part);
      part = " ";
      width = 1;
    }
    part += point;
    width += bytes;
  }
  return [...lines, part].join("\r\n");
}

export function tournamentCalendar(t: Pick<TournamentDetail, "id" | "revision" | "startsAt" | "name">, url: URL, now: number) {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//GrandUMI//Tournament//ZH", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:${escapeText(t.id)}@${url.hostname}`, `SEQUENCE:${t.revision}`,
    `DTSTAMP:${utc(now)}`, `DTSTART:${utc(t.startsAt)}`, `SUMMARY:${escapeText(t.name)}`,
    "DESCRIPTION:请提前签到，开赛前 5 分钟释放未签到名额。对阵公布后请在 5 分钟内落座。",
    `URL:${url.href}`,
    "BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", "DESCRIPTION:请进入 GrandUMI 赛事签到", "END:VALARM",
    "BEGIN:VALARM", "TRIGGER:PT0S", "ACTION:DISPLAY", "DESCRIPTION:请查看 GrandUMI 赛事对阵并落座", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}
