import { translateText } from "./core.mjs";

const LOG_TERMS = {
  开局: { en: "Opening", ja: "開始" },
  效果选择: { en: "Effect choice", ja: "効果選択" },
  公开: { en: "Reveal", ja: "公開" },
  结束: { en: "Match end", ja: "対戦終了" },
  平局申请: { en: "Draw request", ja: "引き分け申請" },
  海克斯: { en: "Hex", ja: "ヘックス" },
  我方: { en: "You", ja: "自分" },
  对手: { en: "Opponent", ja: "相手" },
  当前流程: { en: "the current step", ja: "現在の手順" },
  未知卡牌: { en: "Unknown card", ja: "不明なカード" },
  已选择卡牌: { en: "Card selected", ja: "カードを選択済み" },
  未选择: { en: "No selection", ja: "選択なし" },
  放到牌顶: { en: "Put on top of the deck", ja: "デッキの上に置く" },
  放到牌底: { en: "Put on bottom of the deck", ja: "デッキの下に置く" },
};

// 对应服务端 ActionLogFormatter 已有的文本格式，历史快照也使用同一套模板。
const LOG_TEMPLATES = {
  开局: [
    [/^选择了先手$/, "{actor} chose to go first", "{actor}は先攻を選択"],
    [/^选择了后手$/, "{actor} chose to go second", "{actor}は後攻を選択"],
  ],
  出牌: [
    [/^打出【(?<card>[\s\S]+)】$/, "{actor} played “{card}”", "{actor}が「{card}」を出した"],
  ],
  咚: [
    [/^为【(?<card>[\s\S]+)】附加 (?<count>\d+) 个咚$/, "{actor} attached {count} DON!! to “{card}”", "{actor}が「{card}」にドン!!を{count}枚付与"],
    [/^撤回了为【(?<card>[\s\S]+)】附加的 (?<count>\d+) 个咚$/, "{actor} undid attaching {count} DON!! to “{card}”", "{actor}が「{card}」へのドン!!{count}枚の付与を取り消した"],
  ],
  攻击: [
    [
      /^【(?<card>[\s\S]+)】(?<power>-?\d+|\?) vs (?<side>我方|对手|玩家\d+)【(?<target>[\s\S]+)】(?<targetPower>-?\d+|\?)$/,
      "{actor} attacked with “{card}” ({power}) against “{target}” ({side}, {targetPower})",
      "{actor}の「{card}」（{power}）が{side}の「{target}」（{targetPower}）にアタック",
    ],
  ],
  阻挡: [
    [/^用【(?<card>[\s\S]+)】宣言【阻挡者】$/, "{actor} declared “{card}” as a Blocker", "{actor}が「{card}」で【ブロッカー】を発動"],
    [/^不进行阻挡$/, "{actor} passed without blocking", "{actor}はブロックしなかった"],
  ],
  反击: [
    [/^使用反击 \+(?<power>\d+)$/, "{actor} used Counter +{power}", "{actor}がカウンター +{power} を使用"],
  ],
  启动效果: [
    [/^发动【(?<card>[\s\S]+)】的效果$/, "{actor} activated the effect of “{card}”", "{actor}が「{card}」の効果を発動"],
  ],
  效果选择: [
    [/^完成了 (?<source>当前流程|【[\s\S]+】) 的非公开选择$/, "{actor} made a private choice for {source}", "{actor}が{source}の非公開の選択を完了"],
    [
      /^处理 (?<source>当前流程|【[\s\S]+?】)(?:：“(?<prompt>[\s\S]*)”)? → (?<selection>[\s\S]+)$/,
      "{actor} resolved {source}{prompt} → {selection}",
      "{actor}が{source}を処理{prompt} → {selection}",
    ],
  ],
  公开: [
    [/^公开 (?<selection>【[\s\S]+】)$/, "{actor} revealed {selection}", "{actor}が{selection}を公開"],
  ],
  海克斯: [
    [/^令【(?<card>[\s\S]+)】移除全部 (?<count>\d+) 个咚$/, "{actor} removed all {count} DON!! from “{card}”", "{actor}が「{card}」からドン!!を{count}枚すべて取り除いた"],
    [/^刷新了一个私密候选$/, "{actor} refreshed a private option", "{actor}が非公開の候補を1つ更新"],
    [/^获得【(?<card>[\s\S]+)】$/, "{actor} obtained “{card}”", "{actor}が「{card}」を獲得"],
  ],
  结束: [
    [/^投降$/, "{actor} surrendered", "{actor}が投了"],
    [/^双方同意因 Bug 平局$/, "Both players agreed to a draw due to a bug", "両者が不具合による引き分けに同意"],
  ],
  平局申请: [
    [/^请求因 Bug 平局$/, "{actor} requested a draw due to a bug", "{actor}が不具合による引き分けを申請"],
    [/^拒绝平局申请（第 (?<count>\d+) 次）$/, "{actor} rejected the draw request ({count} total)", "{actor}が引き分け申請を拒否（{count}回目）"],
  ],
  GM: [
    [/^将【(?<card>[\s\S]+)】加入手牌$/, "{actor} added “{card}” to hand", "{actor}が「{card}」を手札に加えた"],
    [
      /^将【(?<card>[\s\S]+)】置于(?<side>我方|对手|玩家\d+)生命区顶端$/,
      "{actor} put “{card}” on top of the Life cards ({side})",
      "{actor}が「{card}」を{side}のライフの一番上に置いた",
    ],
    [/^增加 (?<count>\d+) 个咚$/, "{actor} added {count} DON!!", "{actor}がドン!!を{count}枚追加"],
    [/^将【(?<card>[\s\S]+)】打出到场上$/, "{actor} put “{card}” on the field", "{actor}が「{card}」を場に出した"],
    [/^KO 了(?<side>我方|对手|玩家\d+)全部角色（(?<count>\d+) 张）$/, "{actor} K.O.'d all Characters ({side}, {count})", "{actor}が{side}のキャラクターをすべてKO（{count}枚）"],
    [/^横置了(?<side>我方|对手|玩家\d+)全部角色（(?<count>\d+) 张）$/, "{actor} rested all Characters ({side}, {count})", "{actor}が{side}のキャラクターをすべてレスト（{count}枚）"],
  ],
  "": [
    [/^—— 第 (?<count>\d+) 回合 · (?<side>我方|对手|玩家\d+)回合 ——$/, "—— Turn {count} · {side} ——", "—— 第{count}ターン · {side}のターン ——"],
    [/^【GM】开始巡检 OP17 (?<color>[\s\S]+)色卡牌$/, "{actor} [GM] started checking {color} OP17 cards", "{actor}【GM】がOP17の{color}カードの点検を開始"],
    [
      /^【GM】完成 OP17 (?<color>[\s\S]+)色巡检：(?<passed>\d+)\/(?<count>\d+) 通过$/,
      "{actor} [GM] finished checking {color} OP17 cards: {passed}/{count} passed",
      "{actor}【GM】がOP17の{color}カードの点検を完了：{passed}/{count}件合格",
    ],
  ],
};

function translateTerm(value, locale) {
  const player = /^玩家(\d+)$/.exec(value);
  if (player) return (locale === "ja" ? "プレイヤー " : "Player ") + player[1];
  return (Object.hasOwn(LOG_TERMS, value) && LOG_TERMS[value][locale]) || translateText(value, locale);
}

function translateArgument(name, value, locale) {
  const quote = (text) => (locale === "ja" ? "「" + text + "」" : "“" + text + "”");
  if (name === "prompt") {
    return value ? (locale === "ja" ? "：" : ": ") + quote(translateTerm(value, locale)) : "";
  }
  if ((name === "source" || name === "selection") && value.startsWith("【") && value.endsWith("】")) {
    return value.slice(1, -1).split("】、【")
      .map((item) => quote(translateTerm(item, locale)))
      .join(locale === "ja" ? "、" : ", ");
  }
  return translateTerm(value, locale);
}

export function localizeGameLogLine(text, locale) {
  const prefix = /^\[([^\]]+)]\s*/.exec(text);
  const category = prefix?.[1] ?? "";
  const content = text.slice(prefix?.[0].length ?? 0);
  const line = { category, label: category, content, isTurnMark: text.startsWith("——") };
  if (locale !== "en" && locale !== "ja") return line;

  line.label = translateTerm(category, locale);
  const actor = /^(我方|对手|玩家\d+)/.exec(content)?.[0] ?? "";
  const body = content.slice(actor.length);
  const templates = Object.hasOwn(LOG_TEMPLATES, category) ? LOG_TEMPLATES[category] : [];
  for (const [pattern, en, ja] of templates) {
    const match = pattern.exec(body);
    if (!match) continue;

    const values = { ...match.groups, actor };
    line.content = (locale === "ja" ? ja : en).replace(/\{(\w+)\}/g, (_, name) =>
      translateArgument(name, values[name] ?? "", locale),
    );
    break;
  }
  return line;
}
