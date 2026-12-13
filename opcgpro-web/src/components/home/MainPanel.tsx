"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import dynamic from "next/dynamic";
import type { HomeUpdates } from "@/data/changelog";

import PlayerName from "@/components/ui/PlayerName";
import NicknameModal from "./NicknameModal";

import { MessagesSquare, UserRound } from "lucide-react";
import { useState, useRef, useEffect } from "react";
import NextImage from "next/image";
import LobbyPanel from "./LobbyPanel";
import collections from "./PlayerCollection.module.css";
import InviteNotifyOverlay from "./InviteNotifyOverlay";
import UiUpdateNotice from "./UiUpdateNotice";
import TournamentView from "./TournamentView";
import HomeLanding from "./HomeLanding";
import styles from "./Campaign.module.css";
import { useHomeLocation, type HomeView } from "./homeLocation";
import { SiteBottomNav, SiteHeader, type PrimaryActions, type PrimaryPage } from "./SiteNavigation";
import { useNetStore } from "@/store/netStore";
import { HomeRequest } from "@/net/HomeProtocol";
import { getAllCachedCards, loadCardSet } from "@/data/CardLoader";
import { DEFAULT_SEARCH_SETS } from "@/data/cardSets";
import type { CardData } from "@/types/card";
import Modal from "@/components/ui/Modal";
import { PillTabList } from "@/components/ui/PillTabList";
import { BTN_PRIMARY, BTN_SECONDARY, TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";
import { advanceImageFallback, thumbSrc } from "@/lib/sprite";
import { useVirtualList } from "@/hooks/useVirtualList";
import { useLayoutSettings } from "./LayoutSettingsProvider";
import { MaintenanceNotice } from "./MaintenanceControlPanel";

const AdminPanel = dynamic(() => import("./AdminPanel"));
const HistoryPanel = dynamic(() => import("./HistoryPanel"));
const ProfilePanel = dynamic(() => import("./ProfilePanel"));
const DeckEditorWorkspace = dynamic(() => import("@/components/deck-editor/DeckEditorWorkspace"), {
  loading: () => <p role="status" className="grid h-full place-items-center text-sm text-on-surface-muted">正在打开卡组编辑器…</p>,
});
const CardCatalogPanel = dynamic(() => import("./CardCatalogPanel"));
const LeaderLeaderboardPanel = dynamic(() => import("./LeaderLeaderboardPanel"));
const ChangelogModal = dynamic(() => import("./ChangelogModal"));
const DeckChoosePanel = dynamic(() => import("./DeckChoosePanel"));
const PlayerListPanel = dynamic(() => import("./PlayerListPanel"));
const FriendsPanel = dynamic(() => import("./FriendsPanel"));
const FriendlyRoomPanel = dynamic(() => import("./FriendlyRoomPanel"));
const LayoutPreviewFrame = dynamic(() => import("./LayoutPreviewFrame"));

type AvatarVariant = "sidebar" | "header" | "profile";

// 从缓存中找一个名为"路飞"的领航卡作为默认头像
function getDefaultAvatar(): string {
  if (typeof window === "undefined") return "";
  const all = getAllCachedCards();
  const luffy = all.find(
    (c) => c.type === "Leader" && c.name.includes("路飞")
  );
  return luffy?.sprite ?? "";
}

function PlayerAvatar({ variant = "sidebar" }: { variant?: AvatarVariant }) {
  useCardArtVersion();
  const playerName = useNetStore((s) => s.playerName);
  const cloudAvatar = useNetStore((s) => s.avatar);
  const canChangeDisplayName = useNetStore((s) => s.canChangeDisplayName);

  const [nicknameOpen, setNicknameOpen] = useState(false);

  const [avatarSrc, setAvatarSrc] = useState("");
  const [showPicker, setShowPicker] = useState(false);

  useEffect(() => {
    setAvatarSrc(cloudAvatar || getDefaultAvatar());
  }, [cloudAvatar]);

  const startEdit = () => {
    if (!canChangeDisplayName) {
      useNetStore.getState().setError("昵称仅可修改一次，当前账号已使用改名机会");
      return;
    }
    setNicknameOpen(true);
  };

  // 改名的网络调用与连接失败提示保持原样，只是入口从行内输入换成弹窗。
  const confirmNickname = (name: string) => {
    if (!HomeRequest.updateProfile(name, avatarSrc)) {
      useNetStore.getState().setError("网络未连接，昵称未修改，请连接后重试");
    }
    setNicknameOpen(false);
  };

  const handleSelectAvatar = (card: CardData) => {
    const sprite = card.sprites?.length
      ? card.sprites[card.sprites.length - 1]
      : card.sprite ?? "";
    setAvatarSrc(sprite);
    if (!HomeRequest.updateProfile(playerName, sprite)) {
      useNetStore.getState().setError("网络未连接，头像仅在本次页面生效");
    }
    setShowPicker(false);
  };

  const avatarSize = variant === "profile" ? "h-16 w-16" : variant === "header" ? "h-11 w-11" : "h-10 w-10";
  const imageSize = variant === "profile" ? "64px" : variant === "header" ? "44px" : "40px";

  return (
    <>
      <div className={variant === "profile" ? "flex items-center gap-4" : variant === "header" ? "flex items-center" : "mb-1 flex flex-col items-center gap-1"}>
        <button
          type="button"
          onClick={() => setShowPicker(true)}
          aria-label="更换头像"
          className={`relative ${avatarSize} shrink-0 overflow-hidden rounded-full border-2 border-outline bg-surface-subtle transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary`}
        >
          {avatarSrc ? (
            <NextImage
              src={thumbSrc(avatarSrc)}
              alt="头像"
              fill
              sizes={imageSize}
              className="object-cover object-top rounded-full"
              style={{ transform: "scale(1.1)" }}
              draggable={false}
              onError={(event) => advanceImageFallback(event.currentTarget, [avatarSrc])}
            />
          ) : (
            <span className="text-label-sm font-bold text-on-surface">
              {playerName ? playerName[0].toUpperCase() : "?"}
            </span>
          )}
        </button>
        {variant !== "header" && (
          <div className={variant === "profile" ? "min-w-0 flex-1" : "w-16"}>
            {variant === "profile" && <p className="mb-1 text-body-sm text-on-surface-muted">当前玩家</p>}
            <button
              type="button"
              onClick={startEdit}
              disabled={!canChangeDisplayName}
              title={canChangeDisplayName ? "更改昵称（仅限一次）" : "昵称已修改，无法再次更改"}
              className={`${variant === "profile" ? "min-h-11 w-full text-left text-lg font-bold text-on-surface" : "min-h-8 w-full text-center text-[11px] text-on-surface-muted"} truncate rounded-[8px] transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-on-surface-muted disabled:hover:text-on-surface-muted`}
            >
              <PlayerName name={playerName || "未知"} />
            </button>
            {variant === "profile" && (
              <p className={`mt-1 text-label-sm ${canChangeDisplayName ? "text-warning" : "text-on-surface-muted"}`}>
                {canChangeDisplayName ? "昵称可修改 1 次，确认后无法再次修改" : "昵称已修改，无法再次更改"}
              </p>
            )}
          </div>
        )}
      </div>

      {/* 更改昵称弹窗 */}
      <NicknameModal
        open={nicknameOpen}
        onClose={() => setNicknameOpen(false)}
        currentName={playerName}
        canChangeDisplayName={canChangeDisplayName}
        onConfirm={confirmNickname}
      />

      {/* 头像选择弹窗 */}
      <AvatarPicker
        open={showPicker}
        onClose={() => setShowPicker(false)}
        onSelect={handleSelectAvatar}
        current={avatarSrc}
      />
    </>
  );
}

// ── 头像选择器 ──────────────────────────────────────────────────────────────

function AvatarPicker({
  open,
  onClose,
  onSelect,
  current,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (card: CardData) => void;
  current: string;
}) {
  const [leaders, setLeaders] = useState<CardData[]>([]);
  const [loading, setLoading] = useState(false);
  // 参考稿 25 的页脚需要"保存头像"才落库，所以网格点击先记为待保存选中，
  // 真正应用仍由既有的 onSelect 完成，不新增第二条写入路径。
  const [pending, setPending] = useState<CardData | null>(null);

  useEffect(() => {
    if (!open) {
      setPending(null);
      return;
    }
    async function load() {
      setLoading(true);
      const allCached = getAllCachedCards();
      if (allCached.length === 0) {
        // 尚未加载过，先加载默认卡集
        for (const setName of DEFAULT_SEARCH_SETS) {
          await loadCardSet(setName).catch(() => {});
        }
      }
      const all = getAllCachedCards();
      setLeaders(all.filter((c) => c.type === "Leader"));
      setLoading(false);
    }
    load();
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="PROFILE · AVATAR"
      title="选择头像"
      size="md"
      mobileSheet
      footer={
        <>
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>取消</button>
          <button
            type="button"
            onClick={() => {
              if (pending) onSelect(pending);
            }}
            disabled={!pending}
            title={pending ? "保存并应用所选头像" : "请先在下方选择一张领航卡头像"}
            className={BTN_PRIMARY}
          >
            保存头像
          </button>
        </>
      }
    >
      <p aria-live="polite" className="mb-3 text-body-sm text-on-surface-muted">
        {pending ? `已选择 ${pending.name}，点击“保存头像”应用` : "从领航卡中选择头像"}
      </p>
      {loading ? (
        <p className="py-8 text-center text-body-sm text-on-surface-muted">加载中...</p>
      ) : (
        <AvatarGrid leaders={leaders} current={current} pending={pending} onPick={setPending} />
      )}
    </Modal>
  );
}

// 头像网格：虚拟滚动 + 缩略图 + 懒加载，避免一次性请求全部领航卡原图拖垮服务器。
// 单独组件，仅在 Modal 打开时挂载，确保 useVirtualList 正确绑定到滚动容器。
const AVATAR_ITEM = 56; // 单元 56px（w-14/h-14）
const AVATAR_GAP = 8;   // gap-2

function AvatarGrid({
  leaders,
  current,
  pending,
  onPick,
}: {
  leaders: CardData[];
  current: string;
  pending: CardData | null;
  /** 只记录待保存选中；真正落库由页脚“保存头像”触发。 */
  onPick: (card: CardData) => void;
}) {
  useCardArtVersion();
  const { containerRef, totalHeight, visibleItems } = useVirtualList({
    itemCount: leaders.length,
    itemHeight: AVATAR_ITEM,
    rowWidth: AVATAR_ITEM,
    columns: 4,
    gap: AVATAR_GAP,
  });

  return (
    <div ref={containerRef} className="h-80 overflow-y-auto">
      <div style={{ position: "relative", height: totalHeight }}>
        {visibleItems.map(({ index, row, col }) => {
          const card = leaders[index];
          if (!card) return null;
          const sprite = card.sprites?.length
            ? card.sprites[card.sprites.length - 1]
            : card.sprite ?? "";
          const isCurrent = sprite === current;
          const isPending = pending?.number === card.number;
          return (
            <button
              key={card.number}
              onClick={() => onPick(card)}
              aria-pressed={isPending}
              style={{
                position: "absolute",
                top: row * (AVATAR_ITEM + AVATAR_GAP),
                left: col * (AVATAR_ITEM + AVATAR_GAP),
                width: AVATAR_ITEM,
                height: AVATAR_ITEM,
              }}
              className={`overflow-hidden rounded-full border-2 transition-[color,background-color,border-color,box-shadow,transform] ${
                isPending
                  ? "border-primary ring-2 ring-primary/40"
                  : isCurrent
                    ? "border-primary"
                    : "border-outline hover:border-outline-strong"
              }`}
              title={card.name}
            >
              {/* 用缩略图（约原图 15%）+ 原生懒加载；缩略图缺失则回退原图 */}
              <img
                src={thumbSrc(sprite)}
                alt={card.name}
                loading="lazy"
                decoding="async"
                draggable={false}
                className="h-full w-full object-cover object-top"
                style={{ transform: "scale(1.1)" }}
                onError={(event) => advanceImageFallback(event.currentTarget, [sprite, card.image])}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function MainPanel({ onOpenFeedback, updates }: { onOpenFeedback: () => void; updates: HomeUpdates }) {
  const destination = useHomeLocation("lobby");
  const { view, open } = destination;
  const setView = (next: HomeView) => destination.open({ view: next });
  const [showPlayerList, setShowPlayerList] = useState(false);
  const [changelogId, setChangelogId] = useState<string | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const { mode: layoutMode, openSettings } = useLayoutSettings();
  const friendlyRoomId = useNetStore((s) => s.friendlyRoom?.roomId);
  const lastFriendlyRoomId = useRef<string | undefined>(undefined);
  const connState = useNetStore((s) => s.connState);
  const onlineCount = useNetStore((s) => s.onlineCount);
  const avatar = useNetStore((s) => s.avatar);
  const incomingFriendCount = useNetStore((s) => s.incomingFriendRequests.length);
  const maintenance = useNetStore((s) => s.maintenance);
  const unread = useNetStore((s) => Object.values(s.friendChatUnreadByAccount).reduce((a,b) => a + b, 0));
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const observer = new ResizeObserver(() => setWide(shell.clientWidth >= 1200));
    observer.observe(shell);
    return () => observer.disconnect();
  }, []);

  const changeSocialPanel = (show: boolean) => {
    if (wide && view === "lobby") {
      try { localStorage.setItem("grandumi.lobby.social.collapsed", show ? "0" : "1"); } catch { /* 仅本次生效。 */ }
    }
    setSocialOpen(show);
  };

  useEffect(() => {
    let collapsed = false;
    try { collapsed = localStorage.getItem("grandumi.lobby.social.collapsed") === "1"; } catch { /* 无法访问偏好时沿用默认布局。 */ }
    setSocialOpen(wide && !collapsed && view === "lobby" && !friendlyRoomId);
  }, [wide, view, friendlyRoomId]);

  useEffect(() => {
    if (connState === "connected") HomeRequest.requestMaintenanceState();
  }, [connState]);

  // 仅在进入新房间时打开大厅，玩家切换站内页签时保留房间。
  useEffect(() => {
    const joinedRoom = friendlyRoomId && friendlyRoomId !== lastFriendlyRoomId.current;
    lastFriendlyRoomId.current = friendlyRoomId;
    if (joinedRoom && view !== "lobby") open({ view: "lobby", battleMode: "friend" }, true);
  }, [friendlyRoomId, open, view]);

  const activePrimaryPage: PrimaryPage | undefined = view === "builder" ? "deck"
    : view === "home" || view === "catalog" || view === "deck" || view === "stats" || view === "lobby" || view === "tournaments" ? view : undefined;
  const navigation: PrimaryActions = {
    home: () => setView("home"),
    catalog: () => setView("catalog"),
    deck: () => setView("builder"),
    tournaments: () => setView("tournaments"),
    stats: () => setView("stats"),
    lobby: () => setView("lobby"),
  };
  const profileActive = view === "profile" || view === "history" || view === "admin";
  const unreadTotal = incomingFriendCount + unread;

  return (
    <LayoutPreviewFrame mode={layoutMode} fillMobileViewport>
      <div
        ref={shellRef} className={"flex h-full flex-col overflow-hidden " + styles.workbench}
        style={{
          paddingTop: "max(var(--layout-safe-top, 0px), var(--global-announcement-height, 0px))",
          paddingLeft: "var(--layout-safe-left, 0px)",
          paddingRight: "var(--layout-safe-right, 0px)",
          paddingBottom: "var(--layout-safe-bottom, 0px)",
        }}
      >
        <SiteHeader active={activePrimaryPage} actions={navigation}>
          <span
            aria-hidden="true"
            className="mx-0.5 hidden h-4 w-px shrink-0 bg-gradient-to-b from-transparent via-on-primary/25 to-transparent @[1200px]:block"
          />
          <div className="inline-flex h-11 shrink-0 items-center rounded-[10px] border border-on-primary/14 bg-black/18 p-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-sm @[1200px]:h-9 @[1200px]:p-0.5">
            <button
              type="button"
              aria-label={`查看 ${onlineCount} 名在线玩家`}
              aria-haspopup="dialog"
              title="查看在线玩家"
              onClick={() => setShowPlayerList(true)}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] min-w-11 px-1 @[496px]:px-2.5 text-mono-sm tabular-nums text-on-primary/90 transition-colors duration-state-change hover:bg-on-primary/12 hover:text-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary @[1200px]:h-8"
            >
              <span aria-hidden="true" className="relative flex size-2 shrink-0 items-center justify-center">
                <span className="online-dot absolute inline-flex size-full animate-ping rounded-full opacity-50 motion-reduce:animate-none" />
                <span className="online-dot relative inline-flex size-2 rounded-full shadow-[0_0_8px_rgba(34,197,94,0.85)]" />
              </span>
              <span className="font-semibold text-on-primary">{onlineCount}</span>
              <span className="hidden font-body text-[12px] font-medium text-on-primary/65 @[900px]:inline">人在线</span>
            </button>
            <span aria-hidden="true" className="mx-0.5 h-3.5 w-px shrink-0 bg-on-primary/15" />
            <button
              type="button"
              aria-expanded={socialOpen}
              onClick={() => changeSocialPanel(!socialOpen)}
              className={
                "relative inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] min-w-11 px-1 @[496px]:px-2.5 text-label-md transition-all duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary @[1200px]:h-8 " +
                (socialOpen
                  ? "bg-on-primary/18 text-on-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                  : "text-on-primary/85 hover:bg-on-primary/12 hover:text-on-primary")
              }
            >
              <MessagesSquare aria-hidden="true" className="size-4 shrink-0 opacity-85" strokeWidth={1.8} />
              <span className="sr-only @[768px]:not-sr-only">好友与聊天</span>
              {unreadTotal > 0 && (
                <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-error px-1 text-center text-[10px] font-bold leading-4 text-on-primary shadow-sm @[768px]:static @[768px]:ml-0.5 @[768px]:min-w-[18px] @[768px]:px-1.5">
                  {unreadTotal}
                </span>
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setView("profile")}
            aria-label="个人中心"
            aria-current={profileActive ? "page" : undefined}
            className={
              "group inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border pl-1.5 pr-1.5 text-label-md transition-all duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary @[768px]:pr-3 @[1200px]:h-9 @[1200px]:min-w-0 " +
              (profileActive
                ? "border-transparent bg-on-primary text-primary shadow-sm"
                : "border-on-primary/22 bg-on-primary/12 text-on-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_2px_rgba(0,0,0,0.12)] hover:border-on-primary/35 hover:bg-on-primary/20")
            }
          >
            <span
              aria-hidden="true"
              className={
                "relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 transition-transform duration-state-change group-hover:scale-105 " +
                (profileActive
                  ? "bg-primary-tint text-primary ring-primary/20"
                  : "bg-on-primary/15 text-on-primary ring-on-primary/30")
              }
            >
              {avatar ? (
                <NextImage
                  src={thumbSrc(avatar)}
                  alt=""
                  fill
                  sizes="24px"
                  className="object-cover object-top"
                  unoptimized
                />
              ) : (
                <UserRound className="size-3.5" strokeWidth={2} />
              )}
            </span>
            <span className="sr-only @[768px]:not-sr-only">个人中心</span>
          </button>
        </SiteHeader>

        <div className="relative flex min-h-0 flex-1">
          <main data-paper-ui className={"flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden " + (view === "home" || view === "builder" || view === "deck" ? "" : styles.sitePanel)}>
            {(view === "home" || view === "lobby") && <UiUpdateNotice />}
            {maintenance.enabled && !maintenance.canManage && <MaintenanceNotice />}
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {view === "home" && (
                <HomeLanding
                  updates={updates}
                  playLabel="前往对战大厅"
                  onNavigate={destination.open}
                  onOpenChangelog={(id) => setChangelogId(id ?? "")}
                  onOpenFeedback={onOpenFeedback}
                />
              )}
              {view === "lobby" && (friendlyRoomId
                ? <FriendlyRoomPanel />
                : <LobbyPanel key={destination.battleMode} initialMode={destination.battleMode} onGoToDeck={battleMode => open({ view: "deck", battleMode })} />)}
              {(view === "builder" || view === "deck") && (
                <DeckChoosePanel onDeckSelected={() => open({ view: "lobby", battleMode: destination.battleMode })} onOpenDraft={(draft) => open({ view: "builder", builder: draft })}>
                  <DeckEditorWorkspace draft={destination.builder} />
                </DeckChoosePanel>
              )}
              {view === "tournaments" && <TournamentView key={destination.tournamentId} tournamentId={destination.tournamentId} />}
              {view === "catalog" && <CardCatalogPanel key={JSON.stringify(destination.catalog)} initialFilters={destination.catalog} />}
              {view === "stats" && <LeaderLeaderboardPanel initialLeader={destination.leader} initialMatchups={destination.matchups} />}
              {view === "admin" && (
                <AdminPanel
                  onOpenPlayers={() => setShowPlayerList(true)}
                  onReturnToLobby={() => setView("lobby")}
                  onOpenTournaments={() => setView("tournaments")}
                />
              )}
              {profileActive && view !== "admin" && (
                <div className={collections.subnav}>
                  <PillTabList as="nav" aria-label="个人中心" className="w-fit max-w-full">
                    {([["profile", "个人资料"], ["history", "对局记录"]] as const).map(([page, label]) => {
                      const active = view === page;
                      return (
                        <button
                          key={page}
                          type="button"
                          aria-current={active ? "page" : undefined}
                          onClick={() => setView(page)}
                          className={TAB_BASE + " " + (active ? TAB_ACTIVE : TAB_IDLE)}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </PillTabList>
                </div>
              )}
              {view === "history" && <div className="min-h-0 flex-1"><HistoryPanel /></div>}
              {view === "profile" && (
                <div className="min-h-0 flex-1"><ProfilePanel
                  profileEditor={<PlayerAvatar variant="profile" />}
                  onOpenAdmin={maintenance.canManage ? () => setView("admin") : undefined}
                  onOpenSettings={openSettings}
                  onOpenFeedback={onOpenFeedback}
                /></div>
              )}
            </div>
          </main>


          {socialOpen && (
            <aside
              aria-label="好友与聊天"
              data-paper-ui
              className={`pointer-events-none z-30 flex min-h-0 text-on-surface [padding-right:var(--layout-safe-right,0px)] ${
                wide && view === "lobby" ? "shrink-0" : "absolute inset-y-0 right-0"
              }`}
            >
              <FriendsPanel open embedded onClose={() => changeSocialPanel(false)} />
            </aside>
          )}
        </div>
        {/* 底栏排在主区之后、shell 之内：作为 flex 子元素它不遮挡内容，也不需要 z-index。 */}
        <SiteBottomNav active={activePrimaryPage} actions={navigation} guest={false} />
        <PlayerListPanel open={showPlayerList} onClose={() => setShowPlayerList(false)} />
        <InviteNotifyOverlay />
        {changelogId !== null && <ChangelogModal open entryId={changelogId ?? undefined} onClose={() => setChangelogId(null)} />}
      </div>
    </LayoutPreviewFrame>
  );
}
