import descriptions from "@/data/cardEffects.zh-CN.json";
import { withContentArtwork } from "@/lib/sprite";
import type { SearchSources } from "./advancedCardSearch";

// 仅由按需加载的图鉴和组卡器引入，避免其他只需颜色或排序的页面加载整份效果正文。
export const cardSearchSources: SearchSources = { effects: descriptions, artwork: withContentArtwork };
