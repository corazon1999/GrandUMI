"use client";

import { useLanguage } from "@/i18n/LanguageProvider";
import { cardRulings } from "@/lib/cardRulings";
import { OfficialRulings } from "./ReferenceReading";

const labels = {
  "zh-CN": { title: "官方问答", direct: "万代查询 · 日文", card: "官方卡页", source: "出处", note: "站内摘要，以万代原文为准。", empty: "本站暂未收录这张卡的问答，可按卡号查阅万代原文。", fallback: "摘要回退至" },
  ja: { title: "公式Q&A", direct: "バンダイで検索", card: "公式カード", source: "出典", note: "当サイトの要約です。公式の原文をご確認ください。", empty: "要約は未収録です。公式サイトでカード番号を検索できます。", fallback: "代替言語" },
  en: { title: "Official Q&A", direct: "Bandai search · JA", card: "Card page", source: "Source", note: "Our summaries. Check Bandai for the original rulings.", empty: "No local summary yet. Look up this number on Bandai’s site.", fallback: "Summary in" },
};

const languageNames = { "zh-CN": "简体中文", en: "English", ja: "日本語" };
const link = "font-semibold text-effect-accent underline underline-offset-4 hover:no-underline focus-visible:outline-2";

export default function CardRulings({ number }: { number: string }) {
  const { locale } = useLanguage();
  const result = cardRulings(number, locale);
  if (!result) return null;
  const { entries, direct, cardPage } = result;
  const text = labels[locale];
  return (
    <section
      data-card-rulings={result.number}
      data-no-i18n
      className="my-1 flow-root border-y border-effect-rule text-sm text-effect-fg"
      onClick={event => event.stopPropagation()}
    >
      <a
        className={`${link} float-right ml-2 py-2.5 text-xs leading-5`}
        href={direct} target="_blank" rel="noopener noreferrer" hrefLang="ja"
      >
        {text.direct} ↗
      </a>
      <details key={result.number}>
        <summary className="cursor-pointer py-2.5 font-bold focus-visible:outline-2">
          {text.title}{entries.length > 0 && <span className="ml-1.5 text-xs tabular-nums text-effect-muted">{entries.length}</span>}
        </summary>
        <div className="mb-2 flex flex-wrap items-center gap-x-2 text-xs leading-5 text-effect-muted">
          <span>{entries.length ? text.note : text.empty}</span>
          <a className={link} href={cardPage} target="_blank" rel="noopener noreferrer" hrefLang="ja">{text.card} ↗</a>
        </div>
        <OfficialRulings key={number} number={number} defaultLanguage={locale==="ja"?"ja":"zh-TW"}/>
        {entries.map(entry => (
          <article key={entry.id ?? entry.question} className="border-t border-effect-rule py-2 leading-relaxed">
            {entry.language !== locale && <p className="text-xs text-effect-muted">{text.fallback} · {languageNames[entry.language]}</p>}
            <p lang={entry.language} className="font-semibold">{entry.question}</p>
            <p lang={entry.language}>{entry.answer}</p>
            <a className={`${link} text-xs`} href={entry.href} target="_blank" rel="noopener noreferrer" hrefLang={entry.source}>
              {entry.id ? `Q${entry.id} · ` : ""}{text.source} · {entry.source === "ja" ? "日本語" : "English PDF"} ↗
            </a>
          </article>
        ))}
      </details>
    </section>
  );
}
