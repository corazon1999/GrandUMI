import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseCard, type CardBundle, type CardCatalogPreview } from "@/data/CardLoader";
import { compareCatalogCardsDescending, isSubscriptOneHiddenByDefault } from "@/lib/cardSearch";

export const dynamic = "force-static";

export async function GET() {
  const file = await readFile(join(process.cwd(), "public/data/allCards.json"), "utf8");
  const { cards, manifest = {}, playability } = JSON.parse(file) as CardBundle;
  const pending = new Set((playability?.cards ?? []).flatMap(({ number, state }) =>
    number && state === "pending" ? [number] : [],
  ));
  const uniqueCards = new Map(cards.map((card) => [card.number, parseCard(card, manifest, pending)]));
  const visibleCards = [...uniqueCards.values()].filter((card) => !isSubscriptOneHiddenByDefault(card));
  visibleCards.sort(compareCatalogCardsDescending);
  const preview: CardCatalogPreview = {
    // 支持当前最宽的八列布局先显示完整两排。
    cards: visibleCards.slice(0, 16),
    totalCount: uniqueCards.size,
    visibleCount: visibleCards.length,
  };

  return Response.json(preview, { headers: { "Cache-Control": "public, max-age=31536000, immutable" } });
}
