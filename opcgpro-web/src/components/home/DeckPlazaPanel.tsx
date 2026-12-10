"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import PlayerName from "@/components/ui/PlayerName";
import { Layers, Upload } from "lucide-react";
import { SelectField, SearchField } from "@/components/ui/FormControls";
import {
  BTN_INLINE,
  BTN_PRIMARY,
  BTN_SECONDARY,
  CHIP_ACTIVE,
  CHIP_IDLE,
  EMPTY,
  FIELD_UNDERLINE,
  PageHeader,
  PageShell,
  TAB_ACTIVE,
  TAB_BASE,
  TAB_IDLE,
} from "@/components/ui/SiteChrome";
import { PillTabList } from "@/components/ui/PillTabList";
import { COLOR_DISPLAY_NAMES, COLOR_STYLES } from "@/lib/colorMap";

import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import { getCard, loadAllCards } from "@/data/CardLoader";
import { loadAllDecks, subscribeDecksUpdated } from "@/data/DeckMapper";
import { useLanguage } from "@/i18n/LanguageProvider";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";
import { generateDeckImage } from "@/lib/deckImageExport";
import { HomeRequest } from "@/net/HomeProtocol";
import type { DeckEntry } from "@/store/deckStore";
import { useNetStore } from "@/store/netStore";
import type { DeckPlazaItem, DeckPlazaSort } from "@/types/net";

type PublishDraft = {
  publicationId?: string;
  sourceDeckName: string;
  title: string;
};

function formatDate(timestamp: number, locale: string) {
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit" }).format(timestamp);
}

function countedCards(cards: string[]) {
  const counts = new Map<string, number>();
  cards.forEach((number) => counts.set(number, (counts.get(number) ?? 0) + 1));
  return [...counts.entries()];
}

type DeckImagePreview = { url: string; width: number; height: number };
type DeckImageState = "loading" | "ready" | "error";

const DECK_PREVIEW_CACHE_LIMIT = 12;
const deckPreviewCache = new Map<string, DeckImagePreview>();

function getCachedDeckPreview(key: string): DeckImagePreview | undefined {
  const hit = deckPreviewCache.get(key);
  if (!hit) return undefined;
  deckPreviewCache.delete(key);
  deckPreviewCache.set(key, hit);
  return hit;
}

function setCachedDeckPreview(key: string, preview: DeckImagePreview) {
  const existing = deckPreviewCache.get(key);
  if (existing && existing.url !== preview.url) URL.revokeObjectURL(existing.url);
  deckPreviewCache.delete(key);
  deckPreviewCache.set(key, preview);
  while (deckPreviewCache.size > DECK_PREVIEW_CACHE_LIMIT) {
    const oldestKey = deckPreviewCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = deckPreviewCache.get(oldestKey);
    deckPreviewCache.delete(oldestKey);
    if (oldest) {
      const previewUrl = oldest.url;
      URL.revokeObjectURL(previewUrl);
    }
  }
}

function DeckDetail({ item, cardsReady }: { item: DeckPlazaItem; cardsReady: boolean }) {
  const { locale } = useLanguage();
  const cacheKey = `${item.id}:${item.updatedAt}`;
  const [preview, setPreview] = useState<DeckImagePreview | null>(() => getCachedDeckPreview(cacheKey) ?? null);
  const [previewState, setPreviewState] = useState<DeckImageState>(() => (getCachedDeckPreview(cacheKey) ? "ready" : "loading"));

  useEffect(() => {
    let disposed = false;
    const cached = getCachedDeckPreview(cacheKey);
    if (cached) {
      setPreview(cached);
      setPreviewState("ready");
      return;
    }
    setPreview(null);
    setPreviewState("loading");

    if (!cardsReady) return () => { disposed = true; };

    const leader = getCard(item.leader);
    const entries: Array<DeckEntry | null> = countedCards(item.cards).map(([number, count]) => {
      const card = getCard(number);
      return card
        ? { card: { ...card, sprite: item.spriteMap[number] || card.sprite }, count }
        : null;
    });
    const mainEntries = entries.filter((entry): entry is DeckEntry => entry !== null);
    if (!leader || mainEntries.length !== entries.length) {
      setPreviewState("error");
      return () => { disposed = true; };
    }

    void generateDeckImage({
      deckName: item.title,
      leader: { ...leader, sprite: item.leaderSprite || leader.sprite },
      entries: mainEntries,
    }).then((generated) => {
      const previewUrl = URL.createObjectURL(generated.blob);
      const next = { url: previewUrl, width: generated.width, height: generated.height };
      setCachedDeckPreview(cacheKey, next);
      if (disposed) return;
      setPreview(next);
      setPreviewState("ready");
    }).catch(() => {
      if (!disposed) setPreviewState("error");
    });

    return () => {
      disposed = true;
    };
  }, [cacheKey, cardsReady, item]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-label-sm text-on-surface-muted">
        <p>作者：<PlayerName name={item.authorName} /> · 更新于 {formatDate(item.updatedAt, locale)}</p>
        <p>{item.leaderName} · {item.leaderColor}</p>
      </div>
      {previewState === "loading" && <div className="grid h-48 place-items-center rounded-[12px] border border-dashed border-outline-strong bg-surface-subtle text-body-sm text-on-surface-muted">正在生成预览…</div>}
      {previewState === "error" && <div className="grid h-48 place-items-center rounded-[12px] border border-error/30 bg-error/10 text-body-sm text-error">生成失败，请重试</div>}
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview.url}
          alt={`${item.title} 一图流预览`}
          width={preview.width}
          height={preview.height}
          className="mx-auto block h-auto max-h-[calc(100dvh-15rem)] w-auto max-w-full rounded-xl object-contain shadow-xl"
          data-testid="deck-plaza-image-preview"
        />
      )}
      </div>
  );
}

export default function DeckPlazaPanel({
  publishDeckName,
  onPublishOpened,
  onGoMine,
}: {
  publishDeckName?: string | null;
  onPublishOpened?: () => void;
  onGoMine: () => void;
}) {
  useCardArtVersion();
  const { t } = useLanguage();
  const connState = useNetStore((state) => state.connState);
  const pageData = useNetStore((state) => state.deckPlazaPage);
  const revision = useNetStore((state) => state.deckPlazaRevision);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [color, setColor] = useState("");
  const [sort, setSort] = useState<DeckPlazaSort>("popular");
  const [mineOnly, setMineOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<DeckPlazaItem | null>(null);
  const [publish, setPublish] = useState<PublishDraft | null>(null);
  const [decks, setDecks] = useState(() => loadAllDecks());
  const [cardsReady, setCardsReady] = useState(false);

  useEffect(() => subscribeDecksUpdated(() => setDecks(loadAllDecks())), []);
  useEffect(() => { loadAllCards().finally(() => setCardsReady(true)); }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === debouncedQuery) return;
    const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [debouncedQuery, query]);

  useEffect(() => {
    if (!publishDeckName) return;
    setPublish({ sourceDeckName: publishDeckName, title: publishDeckName });
    onPublishOpened?.();
  }, [onPublishOpened, publishDeckName]);

  useEffect(() => {
    if (connState !== "connected") return;
    HomeRequest.requestDeckPlaza({ page, pageSize: 20, sort, query: debouncedQuery, color, mineOnly });
  }, [color, connState, debouncedQuery, mineOnly, page, revision, sort]);

  useEffect(() => {
    if (!detail || !pageData) return;
    const refreshed = pageData.items.find((item) => item.id === detail.id);
    if (refreshed && refreshed !== detail) setDetail(refreshed);
  }, [detail, pageData]);

  const openPublish = (item?: DeckPlazaItem) => {
    const firstDeck = Object.keys(decks)[0] ?? "";
    setPublish({
      publicationId: item?.id,
      sourceDeckName: firstDeck,
      title: item?.title ?? firstDeck,
    });
  };

  const submitPublish = () => {
    if (!publish?.sourceDeckName || !publish.title.trim()) return;
    if (HomeRequest.publishDeckPlaza(publish.sourceDeckName, publish.title.trim(), publish.publicationId)) setPublish(null);
  };

  const deletePublication = (item: DeckPlazaItem) => {
    if (!window.confirm(t(`确定删除卡组投稿“${item.title}”吗？本地卡组不会被删除。`))) return;
    HomeRequest.deleteDeckPlaza(item.id);
    if (detail?.id === item.id) setDetail(null);
  };

  const deckEntries = Object.keys(decks);
  const items = pageData?.items ?? [];

  return (
    <section className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain">
      <PageShell width="workbench" className="flex flex-col gap-5 py-6">
        <PageHeader
          eyebrow="Deck Plaza"
          title="卡组广场"
          meta={<span className="text-body-sm text-on-surface-muted">发现热门构筑，一键复制为自己的独立卡组。</span>}
          actions={
            <button
              type="button"
              disabled={deckEntries.length === 0}
              onClick={() => openPublish()}
              className={BTN_PRIMARY + " gap-1.5 px-5 py-2"}
            >
              <Upload size={16} aria-hidden="true" />
              发布卡组
            </button>
          }
        />

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* 左 8 列：浏览控件 + 卡组列表 */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-8">
            <section aria-label="广场筛选与排序" className="flex flex-col gap-4 rounded-[12px] border border-outline bg-surface p-5 shadow-sm">
              <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                <PillTabList role="tablist" aria-label="卡组分类">
                  {([
                    ["popular", "热门"],
                    ["newest", "最新发布"],
                    ["copies", "最多复制"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      role="tab"
                      type="button"
                      aria-selected={sort === value}
                      onClick={() => { setSort(value as DeckPlazaSort); setPage(1); }}
                      className={TAB_BASE + " " + (sort === value ? TAB_ACTIVE : TAB_IDLE)}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    role="tab"
                    type="button"
                    data-pill-static=""
                    aria-selected={mineOnly}
                    onClick={() => { setMineOnly(!mineOnly); setPage(1); }}
                    className={TAB_BASE + " " + (mineOnly ? "bg-primary text-on-primary shadow-sm" : TAB_IDLE)}
                  >
                    我的收藏
                  </button>
                </PillTabList>

                <form role="search" onSubmit={(event) => event.preventDefault()} className="flex flex-1 items-center gap-2 md:max-w-sm">
                  <div className="min-w-0 flex-1">
                    <label htmlFor="plaza-search" className="sr-only">搜索卡组或作者</label>
                    <SearchField
                      id="plaza-search"
                      value={query}
                      onChange={(event) => { setQuery(event.target.value); setPage(1); }}
                      placeholder="搜索卡组或作者"
                    />
                  </div>
                  <button type="submit" className={BTN_SECONDARY + " shrink-0 px-3"}>搜索</button>
                </form>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline pt-3">
                <div className="flex items-center gap-2">
                  <span className="text-label-sm text-on-surface-muted">颜色</span>
                  <div role="group" aria-label="按颜色筛选" className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      aria-pressed={color === ""}
                      onClick={() => { setColor(""); setPage(1); }}
                      className={color === "" ? CHIP_ACTIVE : CHIP_IDLE}
                    >
                      全部颜色
                    </button>
                    {COLOR_DISPLAY_NAMES.map((value) => {
                      const style = COLOR_STYLES[value];
                      const selected = color === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => { setColor(value); setPage(1); }}
                          className={
                            "inline-flex items-center gap-1 rounded-[6px] border px-2.5 py-1 font-mono text-mono-sm " +
                            "transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
                            (selected ? "border-primary bg-primary text-on-primary" : "border-outline bg-surface text-on-surface hover:bg-surface-subtle")
                          }
                        >
                          <span
                            aria-hidden="true"
                            className={`size-2.5 shrink-0 rounded-full ${style.bg} ${selected ? "ring-1 ring-on-primary/70" : ""}`}
                          />
                          {value}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-label-md text-on-surface-muted pointer-fine:min-h-9">
                  <input type="checkbox" checked={mineOnly} onChange={(event) => { setMineOnly(event.target.checked); setPage(1); }} className="accent-primary" />
                  只看我的
                </label>
              </div>
            </section>

            {!pageData ? (
              <section aria-label="加载中" className="grid place-items-center rounded-[12px] border border-outline bg-surface py-20 text-body-sm text-on-surface-muted shadow-sm">
                正在读取卡组广场… {EMPTY}
              </section>
            ) : items.length === 0 ? (
              <section aria-label="暂无公开卡组" className="flex flex-col items-center gap-3 rounded-[12px] border border-outline bg-surface p-10 text-center shadow-sm">
                <Layers size={32} aria-hidden="true" className="text-on-surface-muted" />
                <h2 className="font-display text-headline-md text-on-surface">暂无公开卡组</h2>
                <p className="max-w-md text-body-sm text-on-surface-muted">
                  {query || color || mineOnly ? "当前筛选条件下没有匹配的构筑，试试放宽条件。" : "还没有人发布构筑。发布你的卡组，让其他人一键复制。"}
                </p>
                {(query || color || mineOnly) && (
                  <button
                    type="button"
                    onClick={() => { setQuery(""); setColor(""); setMineOnly(false); setPage(1); }}
                    className="text-label-sm text-primary hover:underline"
                  >
                    清除筛选条件
                  </button>
                )}
              </section>
            ) : (
              <section aria-label="卡组列表" className="grid grid-cols-1 gap-4 md:grid-cols-2 min-[1800px]:grid-cols-3">
                {items.map((item) => (
                  <article key={item.id} className="flex flex-col gap-3 rounded-[12px] border border-outline bg-surface p-4 shadow-sm transition-colors hover:border-primary">
                    <div className="flex items-start gap-3.5 rounded-[8px] border border-outline bg-surface-background p-3">
                      <div className="physical-card relative w-20 shrink-0 overflow-hidden rounded-[4px] border border-outline" style={{ aspectRatio: "5 / 7" }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={thumbSrc(item.leaderSprite || CARD_BACK_SRC)}
                          alt={item.leaderName}
                          className="size-full object-cover"
                          onError={(event) => advanceImageFallback(event.currentTarget, [item.leaderSprite])}
                        />
                        <span aria-hidden="true" className="foil-sheen pointer-events-none absolute inset-0" />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <h2 className="truncate font-display text-headline-md text-on-surface">{item.title}</h2>
                            <p className="mt-0.5 truncate text-label-sm text-on-surface-muted">
                              <PlayerName name={item.authorName} /> · {item.leaderName}
                            </p>
                          </div>
                          {item.owned && (
                            <span className="shrink-0 rounded-[4px] border border-primary/40 bg-primary-tint px-2 py-0.5 text-label-sm text-primary">我的</span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-mono-sm text-on-surface-muted">
                          <span className="rounded-full border border-outline bg-surface px-2 py-0.5">角 {item.charCount}</span>
                          <span className="rounded-full border border-outline bg-surface px-2 py-0.5">事 {item.eventCount}</span>
                          <span className="rounded-full border border-outline bg-surface px-2 py-0.5">场 {item.stageCount}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-outline pt-2">
                      <button
                        type="button"
                        aria-pressed={item.liked}
                        onClick={() => HomeRequest.toggleDeckPlazaLike(item.id)}
                        className={BTN_INLINE + " border " + (item.liked
                          ? "border-error/50 bg-error/10 text-error"
                          : "border-outline text-on-surface-muted hover:text-error")}
                      >
                        {item.liked ? "♥" : "♡"} <span className="tabular-nums">{item.likes}</span>
                      </button>
                      <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">复制 {item.copies}</span>
                      <button
                        type="button"
                        onClick={() => setDetail(item)}
                        className={BTN_INLINE + " ml-auto border border-outline bg-surface text-on-surface hover:bg-surface-subtle"}
                      >
                        查看构筑
                      </button>
                    </div>
                  </article>
                ))}
              </section>
            )}

            {pageData && pageData.total > pageData.pageSize && (
              <div className="flex items-center justify-center gap-3">
                <button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className={BTN_SECONDARY + " disabled:opacity-40"}>上一页</button>
                <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">第 {pageData.page} 页 · 共 {pageData.total} 副</span>
                <button type="button" disabled={!pageData.hasMore} onClick={() => setPage((value) => value + 1)} className={BTN_SECONDARY + " disabled:opacity-40"}>下一页</button>
              </div>
            )}
          </div>

          {/* 右 4 列：广场说明 */}
          <aside aria-label="广场说明" className="flex flex-col gap-4 rounded-[12px] border border-outline bg-surface p-5 shadow-sm lg:sticky lg:top-4 lg:col-span-4">
            <h2 className="border-b border-outline pb-2.5 font-display text-title-md text-on-surface">广场说明</h2>
            <dl className="grid grid-cols-3 gap-2 rounded-[8px] border border-outline bg-surface-background p-3 text-center">
              <div className="flex flex-col gap-0.5">
                <dt className="text-label-sm text-on-surface-muted">投稿</dt>
                <dd className="font-mono text-mono-md text-on-surface tabular-nums">{pageData?.total ?? 0}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-label-sm text-on-surface-muted">本页</dt>
                <dd className="font-mono text-mono-md text-on-surface tabular-nums">{items.length}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-label-sm text-on-surface-muted">我的</dt>
                <dd className="font-mono text-mono-md text-on-surface tabular-nums">{items.filter((item) => item.owned).length}</dd>
              </div>
            </dl>
            <ul className="flex flex-col gap-2 text-body-sm text-on-surface-muted">
              <li>· 发布的是当前构筑快照，之后改动本地卡组不影响投稿。</li>
              <li>· 复制到我的卡组会生成独立副本，可自由修改。</li>
              <li>· 点赞与复制计数由服务器汇总。</li>
            </ul>
            <button type="button" onClick={onGoMine} className={BTN_SECONDARY + " w-full"}>
              返回「我的卡组」
            </button>
          </aside>
        </div>
      </PageShell>

      {/* 卡组详情（xl 档） */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        eyebrow="DECK PLAZA · PREVIEW"
        title="卡组详情"
        mobileSheet
        size="w880"
        maxWidthClass="max-w-6xl"
        footer={detail ? <>
          <button type="button" onClick={() => HomeRequest.toggleDeckPlazaLike(detail.id)} className={BTN_SECONDARY + " mr-auto border-error/40 text-error"}>{detail.liked ? "取消点赞" : "点赞"}</button>
          <button type="button" onClick={() => setDetail(null)} className={BTN_SECONDARY}>关闭</button>
          <button type="button" onClick={() => HomeRequest.copyDeckPlaza(detail.id)} className={BTN_PRIMARY}>复制到我的卡组</button>
        </> : undefined}
      >
        {detail && (
          <>
            <DeckDetail item={detail} cardsReady={cardsReady} key={`${detail.id}-${cardsReady}`} />
            {detail.owned && (
              <div className="mt-4 grid grid-cols-2 gap-2 @[640px]:grid-cols-4">
                <button type="button" onClick={() => { openPublish(detail); setDetail(null); }} className={BTN_PRIMARY}>更新投稿</button>
                <button type="button" onClick={() => deletePublication(detail)} className={BTN_SECONDARY + " border-error/40 text-error"}>删除投稿</button>
              </div>
            )}
            <button type="button" onClick={onGoMine} className="mt-3 w-full text-label-sm text-on-surface-muted hover:text-on-surface">返回「我的卡组」查看已复制内容</button>
          </>
        )}
      </Modal>

      {/* 发布到广场（lg 档，底线表单） */}
      <Modal
        open={Boolean(publish)}
        onClose={() => setPublish(null)}
        eyebrow="DECK PLAZA · PUBLISH"
        title={publish?.publicationId ? "更新卡组投稿" : "发布卡组"}
        size="w740"
        mobileSheet
        footer={<>
          <button type="button" onClick={() => setPublish(null)} className={BTN_SECONDARY}>取消</button>
          <button type="button" disabled={!publish?.sourceDeckName || !publish.title.trim()} onClick={submitPublish} className={BTN_PRIMARY}>
            {publish?.publicationId ? "确认更新" : "确认发布"}
          </button>
        </>}
      >
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-label-sm text-on-surface">选择本地卡组</span>
            <SelectField
              aria-label="选择本地卡组"
              value={publish?.sourceDeckName ?? ""}
              onChange={(event) => setPublish((draft) => draft ? { ...draft, sourceDeckName: event.target.value } : draft)}
              className={FIELD_UNDERLINE}
            >
              <option value="" disabled>请选择卡组</option>
              {deckEntries.map((name) => <option key={name} value={name}>{name}</option>)}
            </SelectField>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-label-sm text-on-surface">广场标题</span>
            <input
              maxLength={50}
              value={publish?.title ?? ""}
              onChange={(event) => setPublish((draft) => draft ? { ...draft, title: event.target.value } : draft)}
              className={FIELD_UNDERLINE}
              placeholder="为这套构筑起个名字"
            />
          </label>
          <p className="text-label-sm text-on-surface-muted">发布的是当前构筑快照，本地卡组之后的删改不会影响投稿。</p>
        </div>
      </Modal>
    </section>
  );
}
