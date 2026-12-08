"use client";

import PlayerName from "@/components/ui/PlayerName";

import { useEffect, useState } from "react";
import CardBack from "@/components/ui/CardBack";
import { showMessage } from "@/components/ui/MessageBox";
import { BTN_SECONDARY } from "@/components/ui/SiteChrome";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";

export const DEFAULT_CARD_BACK_REJECTION_REASON =
  "投稿未通过：禁止使用真人人像、个人照片、违法违规、色情暴力、仇恨歧视、侵权盗用或其他不适合公开展示的内容。请调整后重新投稿。";

export default function CardBackReviewPanel() {
  const queue = useNetStore((state) => state.cardBackReviewQueue);
  const connState = useNetStore((state) => state.connState);
  const canReview = useNetStore((state) => state.maintenance.canManage);
  const [rejectionReason, setRejectionReason] = useState(DEFAULT_CARD_BACK_REJECTION_REASON);
  const [processingId, setProcessingId] = useState<string | null>(null);

  useEffect(() => {
    if (connState === "connected" && canReview) HomeRequest.requestCardBackReviewQueue();
  }, [canReview, connState]);

  useEffect(() => setProcessingId(null), [queue]);

  const review = (cardBackId: string, approved: boolean) => {
    if (!approved && !rejectionReason.trim()) {
      showMessage("请填写未通过理由", "error");
      return;
    }
    setProcessingId(cardBackId);
    if (!HomeRequest.reviewCardBack(cardBackId, approved, approved ? undefined : rejectionReason.trim())) {
      setProcessingId(null);
      showMessage("网络未连接，审核结果未提交", "error");
    }
  };

  if (!canReview) {
    return (
      <section data-paper-ui className="flex h-full items-center justify-center overflow-y-auto bg-surface-background p-5" data-testid="card-back-review">
        <div className="w-full max-w-lg rounded-[12px] border border-error/30 bg-surface px-5 py-12 text-center shadow-sm">
          <p className="font-mono text-mono-sm uppercase tracking-widest text-error">ACCESS RESTRICTED</p>
          <h1 className="mt-2 font-display text-headline-lg text-on-surface">卡背审核</h1>
          <p className="mt-2 text-body-md text-on-surface-muted">当前账号没有卡背审核权限。</p>
        </div>
      </section>
    );
  }

  return (
    <section data-paper-ui className="h-full overflow-y-auto bg-surface-background text-on-surface" data-testid="card-back-review">
      <div className="stitch-workbench px-4 py-5 pb-[max(1.25rem,var(--layout-safe-bottom,env(safe-area-inset-bottom)))] @[720px]:px-6 @[720px]:py-6">
        <header className="flex flex-col gap-3 @[640px]:flex-row @[640px]:items-end @[640px]:justify-between">
          <div>
            <p className="font-mono text-mono-sm uppercase tracking-widest text-warning">Administrator Review</p>
            <h1 className="mt-1 font-display text-headline-lg text-on-surface">卡背审核</h1>
            <p className="mt-1 text-body-sm text-on-surface-muted">审核玩家新投稿；只有通过审核的卡背才会进入公开广场。</p>
          </div>
          <button
            type="button"
            onClick={() => HomeRequest.requestCardBackReviewQueue()}
            disabled={connState !== "connected"}
            className={BTN_SECONDARY + " min-h-11"}
          >
            刷新审核队列
          </button>
        </header>

        <article className="mt-5 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[720px]:p-5">
          <div className="flex flex-col gap-1 @[640px]:flex-row @[640px]:items-center @[640px]:justify-between">
            <h2 className="text-title-md text-on-surface">未通过默认理由</h2>
            <span className="text-body-sm text-on-surface-muted">拒绝投稿时可按实际情况编辑</span>
          </div>
          <textarea
            aria-label="卡背未通过理由"
            value={rejectionReason}
            onChange={(event) => setRejectionReason(event.target.value)}
            maxLength={300}
            rows={4}
            className="mt-3 min-h-28 w-full resize-y rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface outline-none placeholder:text-on-surface-muted focus:border-primary focus:ring-0"
          />
          <p className="mt-2 text-right font-mono text-mono-sm tabular-nums text-on-surface-muted">{rejectionReason.length}/300</p>
        </article>

        <div className="mt-6 flex items-center justify-between gap-3">
          <h2 className="text-title-md text-on-surface">待审核投稿</h2>
          <span className="rounded-full border border-outline bg-surface-subtle px-3 py-1 font-mono text-mono-sm tabular-nums text-on-surface-muted">
            {queue?.length ?? 0} 款
          </span>
        </div>

        {queue === null ? (
          <div className="mt-4 rounded-[12px] border border-outline bg-surface py-16 text-center text-body-md text-on-surface-muted">正在读取审核队列…</div>
        ) : queue.length === 0 ? (
          <div className="mt-4 rounded-[12px] border border-dashed border-outline-strong bg-surface-background/40 py-16 text-center text-body-md text-success">当前没有待审核卡背。</div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 @[520px]:grid-cols-2 @[820px]:grid-cols-3 @[1120px]:grid-cols-4 min-[1680px]:grid-cols-5 min-[2200px]:grid-cols-6">
            {queue.map((item) => {
              const processing = processingId === item.id;
              return (
                <article key={item.id} className="overflow-hidden rounded-[12px] border border-outline bg-surface p-3 shadow-sm">
                  <div className="relative mx-auto aspect-[5/7] w-full max-w-52 overflow-hidden rounded-[8px] border border-outline bg-surface-subtle">
                    <CardBack cardBackId={item.id} decorative />
                    <span className="absolute left-2 top-2 rounded-full bg-warning px-2.5 py-0.5 text-[10px] font-bold text-on-primary">待审核</span>
                  </div>
                  <h3 className="mt-3 truncate text-body-md font-bold text-on-surface" title={item.name}>{item.name}</h3>
                  <p className="mt-1 truncate text-body-sm text-on-surface-muted">投稿者：<PlayerName name={item.authorName} /></p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-on-surface-muted">{new Date(item.createdAt).toLocaleString()}</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => review(item.id, true)}
                      disabled={processingId !== null}
                      className="min-h-11 rounded-[8px] bg-success px-3 text-label-md text-on-primary transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
                    >
                      {processing ? "提交中…" : "通过"}
                    </button>
                    <button
                      type="button"
                      onClick={() => review(item.id, false)}
                      disabled={processingId !== null || !rejectionReason.trim()}
                      className="min-h-11 rounded-[8px] bg-error px-3 text-label-md text-on-primary transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
                    >
                      {processing ? "提交中…" : "未通过"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
