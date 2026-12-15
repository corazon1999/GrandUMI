"use client";

import descriptions from "@/data/cardEffects.zh-CN.json";
import { useCardReading } from "@/hooks/useCardReading";
import { useLanguage } from "@/i18n/LanguageProvider";
import { cardLanguages } from "@/lib/cardReading";
import { translateCardText } from "@/lib/cardEffectTranslation";
import { useRegion } from "./ReferenceReading";
import type { CardData } from "@/types/card";

const effects: Readonly<Record<string, string | undefined>> = descriptions;

const labels = {
  "zh-CN": { effect: "效果文本", trigger: "触发", translated: "站内译文", fallback: "暂无译文，回退至简中", missing: "暂无效果说明" },
  ja: { effect: "効果", trigger: "トリガー", translated: "非公式訳", fallback: "未翻訳・簡体字で表示", missing: "効果の説明は未収録です" },
  en: { effect: "Effect", trigger: "Trigger", translated: "Unofficial translation", fallback: "No translation · showing Simplified Chinese", missing: "Effect text unavailable" },
};
const none = {
  "zh-CN": "无效果", "zh-TW": "無效果", en: "No effect", ja: "効果なし",
  fr: "Sans effet", ko: "효과 없음", th: "ไม่มีเอฟเฟกต์",
};

/** 空字符串是明确的无效果，缺少条目才是未收录。触发与正文分别回退，避免漏掉生命触发。 */
export default function CardMainEffect({ card, compact }: { card: CardData; compact: boolean }) {
  const { locale } = useLanguage();
  const requested = useCardReading(state => state.effect);
  const text = labels[locale];
  const {value:reading}=useRegion(card.number,requested);
  const localized=reading && reading.language===requested && !card.effectEvent.trim();
  const main = localized ? {text:reading.effect,language:requested,fallback:false}
    : translateCardText(card.effectEvent.trim() || effects[card.number], requested);
  const trigger = localized ? {text:reading.trigger,language:requested,fallback:false}
    : translateCardText(card.trigger.trim().replace(/^【触发】\s*/, ""), requested);
  const body = `whitespace-pre-wrap break-words leading-relaxed text-effect-fg ${compact ? "text-xs line-clamp-6" : "text-sm sm:text-base"}`;
  const origin=localized && reading.source==="region" ?
    {"zh-CN":"地区官方卡表",ja:"公式カードリスト",en:"Regional card list"}[locale] :
    localized ? {"zh-CN":"站内译文 · 含机器翻译",ja:"非公式訳・機械翻訳を含む",en:"Unofficial · includes machine translation"}[locale] : text.translated;
  const note = (line: typeof main) => line.fallback ? text.fallback
    : line.language !== "zh-CN" ? `${origin} · ${cardLanguages[line.language]}` : "";
  return (
    <div data-no-i18n className="flex min-w-0 flex-col gap-2">
      {localized && reading.difference && <small>{{"zh-CN":"该地区栏目与站内记录不同，请对照简中。",ja:"地域差があります。簡体字の記録もご確認ください。",en:"Regional fields differ. Compare the original."}[locale]}</small>}
      {(main.text || !trigger.text) && (
        <div className="flex flex-col gap-1">
          <h4 className="text-[11px] font-semibold text-effect-muted">{[text.effect, note(main)].filter(Boolean).join(" · ")}</h4>
          <p data-card-effect-text lang={main.text ? main.language : main.text === "" ? requested : locale} className={body}>
            {main.text === "" ? none[requested] : main.text ?? text.missing}
          </p>
        </div>
      )}
      {trigger.text && (
        <div data-card-trigger-text className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-effect-accent">{[text.trigger, note(trigger)].filter(Boolean).join(" · ")}</span>
          <p lang={trigger.language} className={body}>{trigger.text}</p>
        </div>
      )}
    </div>
  );
}
