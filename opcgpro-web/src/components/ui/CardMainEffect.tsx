"use client";

import descriptions from "@/data/cardEffects.zh-CN.json";

const effects: Readonly<Record<string, string | undefined>> = descriptions;

export default function CardMainEffect({
  number,
  effect,
  hasTrigger,
}: {
  number: string;
  effect: string;
  hasTrigger: boolean;
}) {
  const text = effect || effects[number];
  if (!text) {
    if (hasTrigger) return null;
    return <p className="mt-2 text-sm text-gray-400">{text === "" ? "无效果" : "暂无效果说明"}</p>;
  }
  return (
    <p data-card-effect-text className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200 sm:text-base">
      {text}
    </p>
  );
}
