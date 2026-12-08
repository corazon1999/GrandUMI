"use client";

import descriptions from "@/data/cardEffects.zh-CN.json";

const effects: Readonly<Record<string, string | undefined>> = descriptions;

/**
 * 卡牌主效果正文：外层 CardEffectText 已负责行间距，这里不再带外边距。
 * 空字符串是「无效果」；没有说明文本是「暂无效果说明」。
 */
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
    return <p data-card-effect-text className="text-sm leading-relaxed text-effect-muted">{text === "" ? "无效果" : "暂无效果说明"}</p>;
  }
  return (
    <p data-card-effect-text className="whitespace-pre-wrap break-words font-body text-body-md leading-relaxed text-effect-fg sm:text-base">
      {text}
    </p>
  );
}
