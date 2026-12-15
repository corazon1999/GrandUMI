import { createHash } from "node:crypto";
import translations from "@/data/cardTranslations.json";
import { translateCardText } from "./cardEffectTranslation";
import type { CardReference } from "./officialReading";
import type { CardTextLanguage } from "./cardReading";
import { cardDirectory } from "./cardDirectory";

type RecordRow = {key:string; lines:Record<string,string[]>};
const records:Record<string,RecordRow> = translations;

export function localReading(card:{number:string;name:string;effect:string;trigger:string}, language:CardTextLanguage):CardReference {
  const {number,name,effect}=card;
  const trigger=card.trigger.replace(/^【触发】\s*/,"").trim();
  const local = {name,effect,trigger,source:"local" as const,language:"zh-CN"};
  if(language==="zh-CN") return local;
  const record=records[number];
  const key=createHash("sha256").update([number,effect,trigger].join("\n")).digest("hex").slice(0,20);
  const row=record?.key===key ? record.lines[language] : undefined;
  const main=translateCardText(effect,language);
  const extra=translateCardText(trigger,language);
  if ((main.fallback && !row?.[0]) || (extra.fallback && !row?.[1])) return local;
  return {name:cardDirectory(number)?.[language]?.[1] || name,language,source:"translation",
    effect:main.fallback ? row![0] : main.text || "",trigger:extra.fallback ? row![1] : extra.text || ""};
}
