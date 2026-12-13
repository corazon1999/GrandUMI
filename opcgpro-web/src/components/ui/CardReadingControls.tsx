"use client";

import { useState } from "react";
import { useCardReading } from "@/hooks/useCardReading";
import { useLanguage } from "@/i18n/LanguageProvider";
import { cardPrinting, officialCardPages, type CardArtLanguage, type CardTextLanguage } from "@/lib/cardReading";
import type { CardData } from "@/types/card";

const labels = {
  "zh-CN": {
    art: "卡图", effect: "效果", local: "本地", overlay: "对局叠字", printed: "印次与七语查卡",
    series: "卡号系列", source: "本地图收录", unknown: "此图印次待核对", recorded: "同号收录",
    manual: "* 复制卡号后在官网搜索。各地区收录进度不同。", copy: "复制卡号", copied: "已复制", select: "请选中卡号复制",
    fallback: "所选语言的卡图缺失或异画未匹配，已回退到本地卡图。", failed: "卡图暂不可用。",
    foreign: "外语卡图取自对应地区的万代官网。印次信息按本地图记录。",
  },
  ja: {
    art: "画像", effect: "効果", local: "保存版", overlay: "対戦中に重ねる", printed: "収録情報・7言語検索",
    series: "シリーズ", source: "保存版の収録先", unknown: "収録先は未確認", recorded: "同じ番号の収録先",
    manual: "* 番号をコピーして公式サイトで検索。収録状況は地域により異なります。", copy: "番号をコピー", copied: "コピー済み", select: "番号を選択してコピー",
    fallback: "該当する画像を確認できないため、保存版を表示します。", failed: "画像を表示できません。",
    foreign: "他言語の画像は各地域の公式サイトから表示します。収録情報は保存版のものです。",
  },
  en: {
    art: "Art", effect: "Effect", local: "Local", overlay: "In-game overlay", printed: "Prints & 7 languages",
    series: "Series", source: "Local print", unknown: "Print unverified", recorded: "Also listed in",
    manual: "* Copy the number and search on the official site. Availability varies by region.", copy: "Copy number", copied: "Copied", select: "Select the number to copy",
    fallback: "No matching image available. Showing local art.", failed: "Image unavailable.",
    foreign: "Other images load from Bandai’s regional sites. Print details refer to local art.",
  },
};

const selectStyle = "min-h-8 w-full min-w-0 rounded border border-effect-rule bg-transparent px-1 font-semibold text-effect-fg focus-visible:outline-2 [&>option]:bg-white [&>option]:text-zinc-900";

export default function CardReadingControls({ card, sprite, localFallback, failed }: {
  card: CardData;
  sprite: string;
  localFallback: boolean;
  failed: boolean;
}) {
  const { locale } = useLanguage();
  const text = labels[locale];
  const { art, effect, overlay, change } = useCardReading();
  const [copy, setCopy] = useState<"copy" | "copied" | "select">("copy");
  const print = cardPrinting(card, sprite);
  const pages = officialCardPages(card.number);
  const copyNumber = async () => {
    try {
      await navigator.clipboard.writeText(card.number);
      setCopy("copied");
    } catch {
      setCopy("select");
    }
  };

  return (
    <section
      data-no-i18n data-card-reading
      onClick={event => event.stopPropagation()}
      className="my-1 space-y-2 text-xs leading-relaxed text-effect-muted"
    >
      <div className="grid grid-cols-2 gap-2">
        <label>{text.art}
          <select className={selectStyle} value={art} onChange={event => change({ art: event.target.value as CardArtLanguage })}>
            <option value="zh">{text.local}</option>
            <option value="ja">日本語</option>
            <option value="en">English</option>
          </select>
        </label>
        <label>{text.effect}
          <select className={selectStyle} value={effect} onChange={event => change({ effect: event.target.value as CardTextLanguage })}>
            {pages.map(page => <option key={page.language} value={page.language}>{page.name}</option>)}
          </select>
        </label>
      </div>
      {(failed || localFallback) && <p role="status" className="text-effect-accent">{failed ? text.failed : text.fallback}</p>}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <label className="flex min-h-6 cursor-pointer items-center gap-1 font-semibold text-effect-fg">
          <input type="checkbox" checked={overlay} onChange={event => change({ overlay: event.target.checked })} />
          {text.overlay}
        </label>
        <details className="max-w-full open:basis-full">
          <summary className="min-h-6 w-fit cursor-pointer whitespace-nowrap font-semibold leading-6 text-effect-accent focus-visible:outline-2">
            {text.printed}
          </summary>
          <div className="mt-1 space-y-1.5 rounded-md border border-effect-rule p-2">
            <p>{text.series} · {print.series}{print.index >= 0 && ` · ${print.index + 1} / ${print.count}`}</p>
            <p className="font-semibold text-effect-fg">{text.source} · {print.source || text.unknown}</p>
            {!print.source && print.recorded && <p>{text.recorded} · {print.recorded}</p>}
            {art !== "zh" && <p>{text.foreign}</p>}
            <div className="flex flex-wrap items-center justify-between gap-1 border-t border-effect-rule pt-1">
              <code className="select-all font-bold text-effect-fg">{card.number}</code>
              <button type="button" className="font-bold text-effect-accent underline underline-offset-2" onClick={copyNumber}>
                {text[copy]}
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {pages.map(page => (
                <a
                  key={page.language} href={page.href} hrefLang={page.language} target="_blank" rel="noopener noreferrer"
                  className="rounded border border-effect-rule px-2 py-1 font-semibold text-effect-fg hover:border-effect-accent focus-visible:outline-2"
                >
                  {page.name}{page.manual ? "*" : ""} ↗
                </a>
              ))}
            </div>
            <p>{text.manual}</p>
          </div>
        </details>
      </div>
    </section>
  );
}
