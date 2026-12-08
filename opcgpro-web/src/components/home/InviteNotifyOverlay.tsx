"use client";

import Modal from "@/components/ui/Modal";
import PlayerName from "@/components/ui/PlayerName";

import { useNetStore } from "@/store/netStore";
import { HomeRequest } from "@/net/HomeProtocol";

/** 全局挂载于大厅：监听收到的对战邀请并弹窗，让玩家接受/拒绝（接受后进入友谊战房间） */
export default function InviteNotifyOverlay() {
  const invite    = useNetStore((s) => s.incomingInvite);
  const setInvite = useNetStore((s) => s.setIncomingInvite);

  const accept = () => {
    if (!invite) return;
    HomeRequest.respondInvite(invite.inviteId, true);
    setInvite(null);
  };

  const decline = () => {
    if (!invite) return;
    HomeRequest.respondInvite(invite.inviteId, false);
    setInvite(null);
  };

  return (
    <Modal open={Boolean(invite)} size="sm" mobileSheet layerClassName="z-[60]">
      {invite && (
        <div className="text-center">
          <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">BATTLE INVITE</p>
          <h2 className="mt-1 font-display text-title-md text-on-surface">对战邀请</h2>
          <p className="mt-2 truncate text-body-md font-bold text-primary">
            <PlayerName name={invite.fromName} align="center" />
          </p>
          <p className="mt-1 mb-5 text-body-sm text-on-surface-muted">邀请你进入友谊战房间</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={decline}
              className="min-h-12 flex-1 rounded-[8px] border border-outline bg-surface text-label-md text-on-surface transition-colors duration-state-change hover:bg-surface-subtle"
            >
              拒绝
            </button>
            <button
              type="button"
              onClick={accept}
              className="min-h-12 flex-1 rounded-[8px] bg-primary text-label-md text-on-primary shadow-sm transition-colors duration-state-change hover:bg-primary-hover"
            >
              接受
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
