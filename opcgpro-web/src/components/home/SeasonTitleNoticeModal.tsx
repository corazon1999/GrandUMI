"use client";

import { useEffect, useState } from "react";
import GameOverlayPortal from "@/components/ui/GameOverlayPortal";
import { SeasonHonorBadge } from "@/components/ui/HunterIdentity";
import Modal from "@/components/ui/Modal";
import { showMessage } from "@/components/ui/MessageBox";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";

export default function SeasonTitleNoticeModal() {
  const notice = useNetStore((state) => state.seasonTitleNotices[0]);
  const connected = useNetStore((state) => state.connState === "connected");
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingId) return;
    const timeout = window.setTimeout(() => setPendingId(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [pendingId]);

  function acknowledge() {
    if (!notice) return;
    if (HomeRequest.acknowledgeSeasonTitleNotice(notice.id)) setPendingId(notice.id);
    else showMessage("连接暂不可用，请稍后确认。", "error");
  }

  if (!notice) return null;
  const pending = pendingId === notice.id;
  return (
    <GameOverlayPortal>
      <Modal open title={notice.previousTitle ? "称号已变更" : "获得新称号"}
        size="sm" layerClassName="z-[95]">
        <div className="grid justify-items-center gap-4 text-center">
          {notice.previousTitle && <p className="text-body-sm text-on-surface-muted">原称号「{notice.previousTitle}」已替换为</p>}
          <SeasonHonorBadge title={notice.title} />
          <p className="text-body-sm text-on-surface-muted">可在个人资料的称号展柜选择佩戴。</p>
          <button type="button" onClick={acknowledge} disabled={!connected || pending}
            className="min-h-11 w-full rounded-[8px] bg-primary px-4 py-2 text-label-md text-on-primary disabled:opacity-50">
            {pending ? "正在确认…" : connected ? "知道了" : "等待连接"}
          </button>
        </div>
      </Modal>
    </GameOverlayPortal>
  );
}
