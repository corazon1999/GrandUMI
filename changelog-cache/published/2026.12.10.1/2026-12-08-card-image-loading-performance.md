# 优化卡牌图鉴与构筑页大量卡图加载与滚动性能

- 日期：2026-12-08
- 分类：优化
- 影响范围：卡牌图鉴（`CardCatalogPanel`）、构筑卡组页（`SearchResultPanel`、`DeckInfoPanel`、`CardHoverPreview`、`DeckTools`、`ChangeLeaderModal`）、图片加载基础设施（`slowImageFallback`、`sprite`、`useVirtualList`、`layout`）
- 状态：已完成

## 玩家可见说明

- 优化卡牌图鉴与构筑卡组牌池的快速滚动流畅度：高速拖动滚动条时不再因抢先下载路过的大量卡图而堵塞网络，停稳后目标区域出图更快。
- 优化弱网或线路波动时的卡图回退策略，切换直连线路时继续加载轻量级小图，避免大图抢占带宽。
- 减少构筑页悬停预览、增减卡牌和切换筛选时的卡顿与重复图片请求，并提前预连接静态资源域以加快首屏出图。
- 新增卡图持久化缓存（Service Worker），重复访问图鉴与构筑页时常见卡图可直接从本地缓存瞬时加载。

## 技术说明

- `opcgpro-web/src/lib/slowImageFallback.ts`：默认改用模块级共享单个 `IntersectionObserver` + `WeakMap`，避免每张卡片独立创建和销毁 Observer。
- `opcgpro-web/src/lib/sprite.ts`、`CardCatalogPanel.tsx`、`deck-editor/CardArtImage.tsx`：`catalogImageSrcSet` 支持 `{ direct: true }`，慢图回退切至 `direct.grand-umi.com` 时保留 AVIF 192/256/384 分档，不再退化成 960px WebP 大图。
- `opcgpro-web/src/hooks/useVirtualList.ts`：新增滚动速度门控 `isFastScrolling` 与屏外缓冲行标记 `isOverscan`，配合 `CardCatalogPanel` 与 `SearchResultPanel` 在高速滚动时暂缓新卡片拉图（已显示卡片不卸载防闪烁），并对 overscan 行设置 `fetchPriority="low"`。
- `opcgpro-web/src/components/deck-editor/SearchResultPanel.tsx` 与 `DeckInfoPanel.tsx`：移除无 selector 的 `useDeckStore()` 整店订阅，`CardGridItem` 与 `DeckCardGridItem` 使用 `React.memo` 与稳定回调；`CardGridItem` 细粒度订阅自身 `deckCount`。
- 视觉合成与网络细节：虚拟列表项改用 `translate3d` + `contain: layout style paint`；移除列表角标的 `backdrop-blur`；`CardHoverPreview` 优先复用网格已解码的 `img.currentSrc` 作为底图占位；`DeckArt` 补充 `loading="lazy" decoding="async"`；`ChangeLeaderModal` 网格项增加 `content-visibility: auto`；`layout.tsx` 为 `NEXT_PUBLIC_ASSET_ORIGIN` 添加 `preconnect` / `dns-prefetch`。
- 新增 `opcgpro-web/public/card-art-sw.js` 与 `opcgpro-web/src/components/CardArtCacheProvider.tsx`：仅拦截白名单域名下的不可变 AVIF/WebP 卡图，跨源显式使用 CORS 拉取避免 opaque 配额虚高，按路径+版本号归一化缓存键实现跨域名共享缓存，并在达到 3200 张上限后自动清理旧条目。
- 新增回归测试 `opcgpro-web/tests/card-image-performance.test.mjs`、`opcgpro-web/tests/card-art-sw.test.mjs`。

## 验证结果

- `npx tsc --noEmit` 通过。
- `node --test tests/card-art-sw.test.mjs tests/card-image-performance.test.mjs tests/slow-image-fallback.test.mjs tests/card-image-network-fallback.test.mjs tests/deck-editor-card-art-and-flight.test.mjs tests/card-catalog-leader-power.test.mjs tests/deck-editor-mobile-card-preview.test.mjs tests/deck-editor-toolbar-layout.test.mjs tests/deck-editor-mobile-viewport.test.mjs` 全部 31 项测试通过。
