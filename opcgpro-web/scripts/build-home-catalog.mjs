import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cardArtPaths } from "../src/lib/catalogImageVariants.mjs";
import { HOME_CARD_BATCHES, HOME_DECK_TEMPLATES, HOME_FEATURED_LEADERS, HOME_HERO_CARDS } from "../src/data/homeEditorial.mjs";

const COLORS = ["红", "绿", "蓝", "紫", "黑", "黄"];

function buildHomeCatalog(root, sourceCards, manifest, pendingNumbers) {
  const cards = new Map(sourceCards.map((card) => [card.number, card]));
  const pending = new Set(pendingNumbers);
  const groups = new Map();
  const colorCounts = Object.fromEntries(COLORS.map((color) => [color, 0]));
  const leaders = {};
  for (const card of cards.values()) {
    if (!card.number || !card.name) continue;
    const set = card.number.split("-")[0];
    groups.set(set, (groups.get(set) ?? 0) + 1);
    for (const color of COLORS) {
      if (card.color?.includes(color)) colorCounts[color]++;
    }
    if (card.type === "领航") leaders[card.number] = preview(card);
  }

  function preview(card) {
    const [image] = cardArtPaths(card.number, manifest);
    const fallbackImage = card.image || card.sprite;
    return {
      number: card.number,
      name: card.name,
      color: card.color,
      rarity: card.rarity ?? "",
      image,
      ...(fallbackImage && fallbackImage !== image.split("?")[0] && fallbackImage !== image ? { fallbackImage } : {}),
      pending: pending.has(card.number),
    };
  }

  function cardByNumber(number, leader = false) {
    const card = cards.get(number);
    if (!card || (leader && card.type !== "领航")) throw Error("首页引用了不存在的卡牌或领航 " + number);
    return card;
  }

  const templates = HOME_DECK_TEMPLATES.map(({ entries, leader, core, ...details }) => {
    const leaderCard = cardByNumber(leader, true);
    if (pending.has(leader)) throw Error("推荐卡组领航效果尚未完成 " + leader);
    const seen = new Set();
    const curve = [0, 0, 0, 0, 0, 0];
    let total = 0;
    for (const [number, count] of entries) {
      const card = cardByNumber(number);
      const sharesColor = COLORS.some((color) => leaderCard.color?.includes(color) && card.color?.includes(color));
      const followsLeaderRule = leader !== "ST37-001" || card.keyWords?.includes("阿拉巴斯坦王国");
      if (card.type === "领航" || pending.has(number) || !sharesColor || !followsLeaderRule
          || !Number.isInteger(count) || count < 1 || count > 4 || seen.has(number)) {
        throw Error("首页推荐卡组包含无效卡牌 " + details.id + " / " + number);
      }
      seen.add(number);
      total += count;
      curve[Math.min(5, Math.max(0, Number(card.cost) || 0))] += count;
    }
    if (total !== 50 || core.some((number) => !seen.has(number))) throw Error("首页推荐卡组牌数或核心卡无效 " + details.id);
    return { ...details, leader: preview(leaderCard), core: core.map((number) => preview(cardByNumber(number))), curve, total };
  });

  const catalog = {
    cardCount: cards.size,
    setCount: groups.size,
    colorCounts,
    leaders,
    hero: HOME_HERO_CARDS.map((number) => preview(cardByNumber(number, true))),
    featured: HOME_FEATURED_LEADERS.map(({ number, ...details }) => ({ ...details, card: preview(cardByNumber(number, true)) })),
    batches: HOME_CARD_BATCHES.map((batch) => ({
      ...batch,
      count: batch.sets.reduce((sum, set) => sum + (groups.get(set) ?? 0), 0),
      cards: batch.cards.map((number) => preview(cardByNumber(number))),
    })),
    templates,
  };

  writeFileSync(join(root, "src", "data", "homeCatalog.generated.json"), JSON.stringify(catalog));
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { cards, manifest, playability } = JSON.parse(readFileSync(join(root, "public", "data", "allCards.json"), "utf8"));
buildHomeCatalog(root, cards, manifest, playability.cards.map(({ number }) => number));
