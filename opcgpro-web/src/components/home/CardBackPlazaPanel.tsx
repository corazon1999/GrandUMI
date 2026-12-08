"use client";

import PlayerName from "@/components/ui/PlayerName";

import { useCallback, useEffect, useRef, useState } from "react";
import CardBack from "@/components/ui/CardBack";
import { PillTabList } from "@/components/ui/PillTabList";
import { BTN_SECONDARY, TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";
import { useLanguage } from "@/i18n/LanguageProvider";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";

const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const TARGET_WIDTH = 420;
const TARGET_HEIGHT = 588;
const MAX_UPLOAD_BYTES = 235 * 1024;
const GALLERY_TIMEOUT_MS = 8_000;

type PreparedImage = {
  previewUrl: string;
  mimeType: "image/webp" | "image/jpeg";
  imageBase64: string;
  size: number;
};

type GalleryView = "popular" | "mine";

function canvasBlob(canvas: HTMLCanvasElement, type: "image/webp" | "image/jpeg", quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取压缩图片失败"));
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.readAsDataURL(blob);
  });
}

async function prepareCardBack(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith("image/")) throw new Error("请选择 PNG、JPEG 或 WebP 图片");
  if (file.size > MAX_SOURCE_BYTES) throw new Error("原图不能超过 8MB");

  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = TARGET_WIDTH;
    canvas.height = TARGET_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("浏览器无法处理这张图片");

    const scale = Math.max(TARGET_WIDTH / bitmap.width, TARGET_HEIGHT / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    context.drawImage(bitmap, (TARGET_WIDTH - width) / 2, (TARGET_HEIGHT - height) / 2, width, height);

    let mimeType: PreparedImage["mimeType"] = "image/webp";
    let blob: Blob | null = null;
    for (const quality of [0.88, 0.78, 0.68, 0.56]) {
      blob = await canvasBlob(canvas, mimeType, quality);
      if (blob && blob.size <= MAX_UPLOAD_BYTES) break;
    }
    if (!blob || blob.type !== "image/webp") {
      mimeType = "image/jpeg";
      for (const quality of [0.86, 0.74, 0.62, 0.5]) {
        blob = await canvasBlob(canvas, mimeType, quality);
        if (blob && blob.size <= MAX_UPLOAD_BYTES) break;
      }
    }
    if (!blob || blob.size > MAX_UPLOAD_BYTES) throw new Error("图片压缩后仍过大，请换一张细节较少的图片");

    return {
      previewUrl: URL.createObjectURL(blob),
      mimeType,
      imageBase64: await blobToBase64(blob),
      size: blob.size,
    };
  } finally {
    bitmap.close();
  }
}

export default function CardBackPlazaPanel({ onOpenProfile }: { onOpenProfile: () => void }) {
  const { t } = useLanguage();
  const gallery = useNetStore((state) => state.cardBackGallery);
  const ownedCardBacks = useNetStore((state) => state.cardBackGalleryOwned);
  const galleryTotal = useNetStore((state) => state.cardBackGalleryTotal);
  const galleryNextCursor = useNetStore((state) => state.cardBackGalleryNextCursor);
  const galleryHasMore = useNetStore((state) => state.cardBackGalleryHasMore);
  const galleryLoadingMore = useNetStore((state) => state.cardBackGalleryLoadingMore);
  const gallerySortOrder = useNetStore((state) => state.cardBackGallerySortOrder);
  const setGallerySortOrder = useNetStore((state) => state.setCardBackGallerySortOrder);
  const currentCardBackId = useNetStore((state) => state.cardBackId);
  const connState = useNetStore((state) => state.connState);
  const canManage = useNetStore((state) => state.maintenance.canManage);
  const [name, setName] = useState("");
  const [prepared, setPrepared] = useState<PreparedImage | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [galleryView, setGalleryView] = useState<GalleryView>("popular");
  const [galleryTimedOut, setGalleryTimedOut] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  const requestGallery = useCallback(() => {
    setGalleryTimedOut(false);
    if (!HomeRequest.requestCardBackGallery(gallerySortOrder)) setGalleryTimedOut(true);
  }, [gallerySortOrder]);

  const loadMore = useCallback(() => {
    if (!galleryNextCursor || galleryLoadingMore) return;
    HomeRequest.requestCardBackGallery(gallerySortOrder, galleryNextCursor);
  }, [galleryLoadingMore, galleryNextCursor, gallerySortOrder]);

  useEffect(() => {
    if (connState === "connected") requestGallery();
    else setGalleryTimedOut(false);
  }, [connState, requestGallery]);
  useEffect(() => {
    if (gallery !== null) {
      setGalleryTimedOut(false);
      return;
    }
    if (connState !== "connected" || galleryTimedOut) return;
    const timeout = window.setTimeout(() => setGalleryTimedOut(true), GALLERY_TIMEOUT_MS);
    return () => window.clearTimeout(timeout);
  }, [connState, gallery, galleryTimedOut]);
  useEffect(() => { setSubmitting(false); setDeletingId(null); }, [gallery]);
  useEffect(() => () => { if (prepared) URL.revokeObjectURL(prepared.previewUrl); }, [prepared]);
  useEffect(() => {
    if (galleryView !== "popular" || !galleryHasMore || galleryLoadingMore) return;
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) loadMore(); },
      { root: sectionRef.current, rootMargin: "600px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [galleryHasMore, galleryLoadingMore, galleryView, loadMore]);

  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    setPreparing(true);
    setError("");
    try {
      const next = await prepareCardBack(file);
      setPrepared((previous) => {
        if (previous) URL.revokeObjectURL(previous.previewUrl);
        return next;
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "图片处理失败");
    } finally {
      setPreparing(false);
    }
  };

  const upload = () => {
    const trimmedName = name.trim();
    if (!trimmedName) { setError("请先为卡背定义一个名字"); return; }
    if (!prepared) { setError("请先选择一张卡背图片"); return; }
    setSubmitting(true);
    setError("");
    if (!HomeRequest.uploadCardBack(trimmedName, prepared.mimeType, prepared.imageBase64, gallerySortOrder)) {
      setSubmitting(false);
      setError("网络未连接，暂时无法上传");
      return;
    }
    setGalleryView("mine");
    setName("");
    setPrepared(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const deleteCardBack = (cardBackId: string, cardBackName: string, authorName?: string) => {
    const confirmation = authorName
      ? `确定以管理员身份删除已发布卡背“${cardBackName}”（作者：${authorName}）吗？删除后无法恢复。`
      : `确定删除卡背“${cardBackName}”吗？删除后无法恢复。`;
    if (!window.confirm(t(confirmation))) return;
    setDeletingId(cardBackId);
    setError("");
    if (!HomeRequest.deleteCardBack(cardBackId, gallerySortOrder)) {
      setDeletingId(null);
      setError("网络未连接，暂时无法删除");
    }
  };

  const approvedCardBacks = gallery?.filter((item) => item.reviewStatus === "approved" && item.publiclyListed) ?? [];
  const displayedCardBacks = galleryView === "mine" ? ownedCardBacks : approvedCardBacks;
  const sortDescending = gallerySortOrder === "likesDesc";

  return (
    <section ref={sectionRef} data-paper-ui className="h-full overflow-y-auto bg-surface-background text-on-surface" data-testid="card-back-plaza">
      <div className="stitch-workbench px-4 py-5 pb-[max(1.25rem,var(--layout-safe-bottom,env(safe-area-inset-bottom)))] @[720px]:px-6 @[720px]:py-6">
        <header className="flex flex-col gap-3 @[640px]:flex-row @[640px]:items-end @[640px]:justify-between">
          <div>
            <p className="font-mono text-mono-sm uppercase tracking-widest text-primary">Community Gallery</p>
            <h1 className="mt-1 font-display text-headline-lg text-on-surface">卡背广场</h1>
            <p className="mt-1 text-body-sm text-on-surface-muted">分享你的卡背设计，审核通过后进入广场，红心越多排名越靠前。</p>
          </div>
          <button type="button" onClick={onOpenProfile} className={BTN_SECONDARY + " min-h-11"}>
            查看我的卡背设置
          </button>
        </header>

        <article className="mt-5 grid gap-4 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[720px]:grid-cols-[10rem_minmax(0,1fr)] @[720px]:p-5">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="relative mx-auto aspect-[5/7] w-36 overflow-hidden rounded-[8px] border-2 border-dashed border-outline-strong bg-surface-background text-body-sm text-on-surface-muted transition-colors hover:border-primary hover:text-primary @[720px]:mx-0 @[720px]:w-full"
          >
            {prepared ? <img src={prepared.previewUrl} alt="待上传卡背预览" className="h-full w-full object-cover" /> : <span>{preparing ? "图片处理中…" : "点击选择图片"}</span>}
          </button>
          <div className="min-w-0">
            <h2 className="text-title-md text-on-surface">发布新卡背</h2>
            <p className="mt-1 text-body-sm text-on-surface-muted">上传后将由管理员审核，通过后公开展示。图片会居中裁切为 5:7，并压缩到适合对局加载的大小。</p>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => void chooseFile(event.target.files?.[0])} />
            <label className="mt-4 block text-label-sm text-on-surface-muted" htmlFor="card-back-name">卡背名字</label>
            <input
              id="card-back-name"
              value={name}
              maxLength={30}
              onChange={(event) => setName(event.target.value)}
              placeholder="例如：新世界的黎明"
              className="mt-2 min-h-11 w-full rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface outline-none placeholder:text-on-surface-muted focus:border-primary focus:ring-0"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className={`text-body-sm ${error ? "text-error" : "text-on-surface-muted"}`}>{error || (prepared ? `已压缩至 ${Math.ceil(prepared.size / 1024)}KB` : "支持 PNG / JPEG / WebP，原图最大 8MB")}</p>
              <button type="button" onClick={upload} disabled={preparing || submitting || !prepared || !name.trim()} className="min-h-11 rounded-[8px] bg-primary px-5 text-label-md text-on-primary shadow-sm transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted">
                {submitting ? "发布中…" : "发布到广场"}
              </button>
            </div>
          </div>
        </article>

        <div className="mt-6 flex flex-col gap-3 @[560px]:flex-row @[560px]:items-end @[560px]:justify-between">
          <div>
            <PillTabList role="tablist" aria-label="卡背广场分类">
              <button
                type="button"
                role="tab"
                aria-selected={galleryView === "popular"}
                onClick={() => setGalleryView("popular")}
                className={TAB_BASE + " " + (galleryView === "popular" ? TAB_ACTIVE : TAB_IDLE)}
              >
                热门卡背
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={galleryView === "mine"}
                onClick={() => setGalleryView("mine")}
                className={TAB_BASE + " " + (galleryView === "mine" ? TAB_ACTIVE : TAB_IDLE)}
              >
                我发布的卡背
                {ownedCardBacks.length > 0 && <span className="ml-1.5 font-mono text-xs tabular-nums opacity-75">{ownedCardBacks.length}</span>}
              </button>
            </PillTabList>
            <p className="mt-2 text-body-sm text-on-surface-muted">
              {galleryView === "popular"
                ? sortDescending
                  ? "全部已通过审核的卡背均可浏览；欢迎度从高到低，同票时新发布的在前，滚动到底会自动继续加载。"
                  : "全部已通过审核的卡背均可浏览；欢迎度从低到高，同票时新发布的在前，滚动到底会自动继续加载。"
                : "在这里查看审核状态，并管理你提交的卡背。"}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 @[560px]:justify-end">
            {galleryView === "popular" && (
              <button
                type="button"
                data-testid="card-back-popularity-sort"
                aria-label={t(sortDescending
                  ? "欢迎度当前从高到低，点击切换为从低到高"
                  : "欢迎度当前从低到高，点击切换为从高到低")}
                onClick={() => setGallerySortOrder(sortDescending ? "likesAsc" : "likesDesc")}
                disabled={connState !== "connected"}
                className="min-h-11 min-w-11 rounded-full border border-outline bg-surface px-3.5 text-label-md text-on-surface shadow-sm transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:border-outline disabled:bg-surface-subtle disabled:text-on-surface-muted"
              >
                <span aria-hidden="true" className="mr-1 text-error">♥</span>
                {sortDescending ? "欢迎度：高 → 低" : "欢迎度：低 → 高"}
              </button>
            )}
            <span className="font-mono text-mono-sm tabular-nums text-on-surface-muted">
              {galleryView === "popular" ? `已显示 ${approvedCardBacks.length} / 共 ${galleryTotal} 款` : `${ownedCardBacks.length} 款`}
            </span>
          </div>
        </div>

        {gallery === null ? galleryTimedOut ? (
          <div className="mt-4 rounded-[12px] border border-warning/40 bg-surface px-4 py-12 text-center shadow-sm">
            <p className="text-body-md text-warning">卡背广场响应超时，请检查当前线路后重试。</p>
            <button
              type="button"
              onClick={requestGallery}
              disabled={connState !== "connected"}
              className="mt-4 min-h-11 rounded-[8px] bg-primary px-5 text-label-md text-on-primary shadow-sm transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
            >
              重试
            </button>
          </div>
        ) : (
          <div className="mt-4 rounded-[12px] border border-outline bg-surface py-16 text-center text-body-md text-on-surface-muted">正在读取卡背广场…</div>
        ) : displayedCardBacks?.length === 0 ? (
          <div className="mt-4 rounded-[12px] border border-dashed border-outline-strong bg-surface-background/40 py-16 text-center text-body-md text-on-surface-muted">
            {galleryView === "mine" ? "你还没有发布卡背，可以在上方发布第一款作品。" : "广场还没有投稿，来发布第一款卡背吧。"}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 @[560px]:grid-cols-3 @[820px]:grid-cols-4 @[1120px]:grid-cols-5 min-[1680px]:grid-cols-6 min-[2200px]:grid-cols-7">
            {displayedCardBacks?.map((item, index) => {
              const active = currentCardBackId === item.id;
              const approved = item.reviewStatus === "approved";
              const canDeleteOwned = galleryView === "mine" && item.owned;
              const canAdminDelete = galleryView === "popular" && canManage && approved && item.publiclyListed;
              return (
                <article key={item.id} className={`overflow-hidden rounded-[12px] border bg-surface p-3 shadow-sm ${active ? "border-primary ring-1 ring-primary/30" : "border-outline"}`}>
                  <div className="relative mx-auto aspect-[5/7] w-full max-w-40 overflow-hidden rounded-[8px] border border-outline bg-surface-subtle">
                    <CardBack cardBackId={item.id} decorative lazy />
                    {galleryView === "popular" && <span className="absolute left-2 top-2 rounded-full bg-primary-dark/85 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-on-primary">#{index + 1}</span>}
                    {active && <span className="absolute bottom-2 left-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-on-primary">使用中</span>}
                    {galleryView === "mine" && !approved && (
                      <span className={`absolute bottom-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-bold text-on-primary ${item.reviewStatus === "pending" ? "bg-warning" : "bg-error"}`}>
                        {item.reviewStatus === "pending" ? "待审核" : "未通过"}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-3 truncate text-body-md font-bold text-on-surface" title={item.name}>{item.name}</h3>
                  <p className="mt-1 truncate text-[11px] text-on-surface-muted">by <PlayerName name={item.authorName} />{item.owned ? " · 我的投稿" : ""}</p>
                  {galleryView === "mine" && item.reviewStatus === "rejected" && item.reviewReason && (
                    <p className="mt-2 rounded-[8px] border border-error/30 bg-error/5 px-2.5 py-2 text-[11px] leading-5 text-error">未通过理由：{item.reviewReason}</p>
                  )}
                  <div className="mt-3 grid grid-cols-[auto_1fr] gap-2">
                    <button
                      type="button"
                      disabled={!approved}
                      aria-label={`${item.liked ? "取消" : "添加"}红心，当前 ${item.likes} 个`}
                      aria-pressed={item.liked}
                      onClick={() => HomeRequest.toggleCardBackLike(item.id)}
                      className={`min-h-11 rounded-[8px] border px-3 text-label-md tabular-nums transition-colors disabled:cursor-not-allowed disabled:border-outline disabled:bg-surface-subtle disabled:text-on-surface-muted ${item.liked ? "border-error/50 bg-error/10 text-error" : "border-outline bg-surface text-on-surface-muted hover:border-primary hover:text-primary"}`}
                    >
                      {item.liked ? "♥" : "♡"} {item.likes}
                    </button>
                    <button type="button" disabled={active || !approved} onClick={() => HomeRequest.updateCardBack(item.id)} className="min-h-11 pointer-fine:min-h-9 rounded-[8px] bg-primary px-2 text-label-md text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted">
                      {active ? "已选用" : approved ? "选用并点♥" : "审核后可选"}
                    </button>
                    {(canDeleteOwned || canAdminDelete) && (
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => deleteCardBack(item.id, item.name, canAdminDelete ? item.authorName : undefined)}
                        aria-label={canAdminDelete ? `以管理员身份删除卡背 ${item.name}` : `删除卡背投稿 ${item.name}`}
                        className="col-span-2 min-h-11 pointer-fine:min-h-9 rounded-[8px] border border-error/40 bg-surface px-3 text-label-md text-error transition-colors hover:border-error hover:bg-error/5 disabled:cursor-not-allowed disabled:border-outline disabled:bg-surface-subtle disabled:text-on-surface-muted"
                      >
                        {deletingId === item.id ? "删除中…" : canAdminDelete ? "管理员删除" : "删除投稿"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {gallery !== null && galleryView === "popular" && approvedCardBacks.length > 0 && (
          <div ref={loadMoreSentinelRef} className="flex min-h-24 items-center justify-center py-5" aria-live="polite">
            {galleryHasMore ? (
              <button
                type="button"
                onClick={loadMore}
                disabled={galleryLoadingMore}
                className={BTN_SECONDARY + " min-h-11"}
              >
                {galleryLoadingMore ? "正在加载更多…" : "加载更多卡背"}
              </button>
            ) : (
              <span className="font-mono text-mono-sm tabular-nums text-on-surface-muted">已显示全部 {galleryTotal} 款卡背</span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
