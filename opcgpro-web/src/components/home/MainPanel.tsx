"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import dynamic from "next/dynamic";
import type { HomeUpdates } from "@/data/changelog";

import PlayerName from "@/components/ui/PlayerName";

import { useState, useRef, useEffect } from "react";
import NextImage from "next/image";
import LobbyPanel from "./LobbyPanel";
import collections from "./PlayerCollection.module.css";
import DeckChoosePanel from "./DeckChoosePanel";
import PlayerListPanel from "./PlayerListPanel";
import FriendsPanel from "./FriendsPanel";
import InviteNotifyOverlay from "./InviteNotifyOverlay";
import FriendlyRoomPanel from "./FriendlyRoomPanel";
import UiUpdateNotice from "./UiUpdateNotice";
import HomeLanding from "./HomeLanding";
import styles from "./Campaign.module.css";
import { useHomeLocation, type HomeView } from "./homeLocation";
import { SiteHeader, type PrimaryActions, type PrimaryPage } from "./SiteNavigation";
import { CircleUserRound, MessagesSquare } from "lucide-react";
import { useNetStore } from "@/store/netStore";
import { HomeRequest } from "@/net/HomeProtocol";
import { getAllCachedCards, loadCardSet } from "@/data/CardLoader";
import { DEFAULT_SEARCH_SETS } from "@/data/cardSets";
import type { CardData } from "@/types/card";
import Modal from "@/components/ui/Modal";
import { advanceImageFallback, thumbSrc } from "@/lib/sprite";
import { useVirtualList } from "@/hooks/useVirtualList";
import LayoutPreviewFrame from "./LayoutPreviewFrame";
import { useLayoutSettings } from "./LayoutSettingsProvider";
import { MaintenanceNotice } from "./MaintenanceControlPanel";

const AdminPanel = dynamic(() => import("./AdminPanel"));
const TournamentPanel = dynamic(() => import("./TournamentPanel"));
const HistoryPanel = dynamic(() => import("./HistoryPanel"));
const ProfilePanel = dynamic(() => import("./ProfilePanel"));
const DeckEditorWorkspace = dynamic(() => import("@/components/deck-editor/DeckEditorWorkspace"));
const CardCatalogPanel = dynamic(() => import("./CardCatalogPanel"));
const LeaderLeaderboardPanel = dynamic(() => import("./LeaderLeaderboardPanel"));
const ChangelogModal = dynamic(() => import("./ChangelogModal"));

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

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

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
    setDraft(playerName);
    setEditing(true);
  };

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const confirm = () => {
    const name = draft.trim();
    if (!name) { setEditing(false); return; }
    if (name === playerName) { setEditing(false); return; }
    if (!HomeRequest.updateProfile(name, avatarSrc)) {
      useNetStore.getState().setError("网络未连接，昵称未修改，请连接后重试");
    }
    setEditing(false);
  };

  const cancel = () => setEditing(false);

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
      {editing ? (
        <div className={variant === "profile" ? "flex w-full items-center gap-2" : variant === "header" ? "flex w-20 flex-col items-center gap-1 px-1" : "flex w-16 flex-col items-center gap-1 px-1"}>
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") confirm();
              if (e.key === "Escape") cancel();
            }}
            onBlur={confirm}
            maxLength={16}
            aria-label="玩家昵称"
            className={`${variant === "profile" ? "h-11 flex-1 px-3 text-base" : "w-full px-1 py-1 text-xs"} rounded-lg border border-orange-500 bg-gray-800 text-center text-white outline-none`}
          />
          {variant !== "profile" && <span className="text-[10px] text-gray-600">Enter确认</span>}
          {variant === "profile" && (
            <button type="button" onClick={confirm} className="h-11 rounded-lg bg-orange-500 px-4 text-sm font-bold text-white">
              保存
            </button>
          )}
        </div>
      ) : (
        <div className={variant === "profile" ? "flex items-center gap-4" : variant === "header" ? "flex items-center" : "mb-1 flex flex-col items-center gap-1"}>
          <button
            type="button"
            onClick={() => setShowPicker(true)}
            aria-label="更换头像"
            className={`relative ${avatarSize} shrink-0 overflow-hidden rounded-full border-2 border-gray-700 bg-gray-800 transition-colors hover:border-orange-500 focus-visible:outline-2 focus-visible:outline-orange-400`}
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
              <span className="text-white text-xs font-bold">
                {playerName ? playerName[0].toUpperCase() : "?"}
              </span>
            )}
          </button>
          {variant !== "header" && (
            <div className={variant === "profile" ? "min-w-0 flex-1" : "w-16"}>
              {variant === "profile" && <p className="mb-1 text-sm text-gray-500">当前玩家</p>}
              <button
                type="button"
                onClick={startEdit}
                disabled={!canChangeDisplayName}
                title={canChangeDisplayName ? "更改昵称（仅限一次）" : "昵称已修改，无法再次更改"}
                className={`${variant === "profile" ? "min-h-11 w-full text-left text-lg font-bold text-white" : "min-h-8 w-full text-center text-[11px] text-gray-500"} truncate rounded-lg transition-colors hover:text-orange-300 focus-visible:outline-2 focus-visible:outline-orange-400 disabled:cursor-not-allowed disabled:text-gray-500 disabled:hover:text-gray-500`}
              >
                <PlayerName name={playerName || "未知"} />
              </button>
              {variant === "profile" && (
                <p className={`mt-1 text-xs ${canChangeDisplayName ? "text-amber-300" : "text-gray-500"}`}>
                  {canChangeDisplayName ? "昵称可修改 1 次，确认后无法再次修改" : "昵称已修改，无法再次更改"}
                </p>
              )}
            </div>
          )}
        </div>
      )}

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

  useEffect(() => {
    if (!open) return;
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
    <Modal open={open} onClose={onClose} title="选择头像" mobileSheet maxWidthClass="max-w-md">
      <p className="mb-3 text-sm text-gray-500">从领航卡中选择头像</p>
      {loading ? (
        <p className="text-gray-600 text-xs text-center py-8">加载中...</p>
      ) : (
        <AvatarGrid leaders={leaders} current={current} onSelect={onSelect} />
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
  onSelect,
}: {
  leaders: CardData[];
  current: string;
  onSelect: (card: CardData) => void;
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
          return (
            <button
              key={card.number}
              onClick={() => onSelect(card)}
              style={{
                position: "absolute",
                top: row * (AVATAR_ITEM + AVATAR_GAP),
                left: col * (AVATAR_ITEM + AVATAR_GAP),
                width: AVATAR_ITEM,
                height: AVATAR_ITEM,
              }}
              className={`overflow-hidden rounded-full border-2 transition-all ${
                isCurrent
                  ? "border-orange-500 ring-2 ring-orange-500/40"
                  : "border-gray-700 hover:border-gray-400"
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

  useEffect(() => {
    setSocialOpen(wide && view === "lobby" && !friendlyRoomId);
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
  const toolClass = "relative inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold @[640px]:gap-2 @[640px]:px-3 @[640px]:text-sm " + styles.control;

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
          <button
            type="button"
            aria-label={`查看 ${onlineCount} 名在线玩家`}
            aria-haspopup="dialog"
            title="查看在线玩家"
            onClick={() => setShowPlayerList(true)}
            className={`${toolClass} ${styles.onlinePlayers} min-w-11 justify-center`}
          >
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-green-400" />
            {onlineCount}
          </button>
          <button type="button" aria-expanded={socialOpen} onClick={() => setSocialOpen(!socialOpen)} className={toolClass}>
            <MessagesSquare size={18} aria-hidden="true" /><span className="sr-only @[768px]:not-sr-only">好友与聊天</span>
            {incomingFriendCount + unread > 0 && <span className="rounded-full bg-red-600 px-1 text-xs text-white">{incomingFriendCount + unread}</span>}
          </button>
          <button type="button" onClick={() => setView("profile")} aria-current={profileActive ? "page" : undefined} className={toolClass}>
            <CircleUserRound size={18} aria-hidden="true" /><span className="sr-only @[768px]:not-sr-only">个人中心</span>
            {profileActive && <span aria-hidden="true" className={styles.navMark + " " + styles.selectionMark} />}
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
                : <LobbyPanel key={destination.battleMode} initialMode={destination.battleMode} onGoToDeck={() => setView("deck")} />)}
              {(view === "builder" || view === "deck") && (
                <DeckChoosePanel onDeckSelected={() => setView("lobby")}>
                  <DeckEditorWorkspace draft={destination.builder} />
                </DeckChoosePanel>
              )}
              {view === "tournaments" && <TournamentPanel />}
              {view === "catalog" && <CardCatalogPanel key={JSON.stringify(destination.catalog)} initialFilters={destination.catalog} />}
              {view === "stats" && <LeaderLeaderboardPanel initialLeader={destination.leader} initialMatchups={destination.matchups} />}
              {view === "admin" && (
                <AdminPanel
                  onOpenPlayers={() => setShowPlayerList(true)}
                  onReturnToLobby={() => setView("lobby")}
                  onOpenTournaments={() => setView("tournaments")}
                />
              )}
              {profileActive && view !== "admin" && <nav aria-label="个人中心" className={collections.subnav}>
                {([["profile", "个人资料"], ["history", "对局记录"]] as const).map(([page,label]) =>
                  <button key={page} type="button" aria-current={view === page ? "page" : undefined} onClick={() => setView(page)}>{label}</button>)}
              </nav>}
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


          {socialOpen && <aside aria-label="好友与聊天" data-paper-ui className={"z-20 flex min-h-0 flex-col border-l bg-[var(--paper)] p-3 text-[var(--ink)] " + (wide ? "w-80 shrink-0" : "absolute inset-y-0 right-0 w-full max-w-sm shadow-xl")}>
            <FriendsPanel open embedded onClose={() => setSocialOpen(false)} />
          </aside>}
        </div>
        <PlayerListPanel open={showPlayerList} onClose={() => setShowPlayerList(false)} />
        <InviteNotifyOverlay />
        {changelogId !== null && <ChangelogModal open entryId={changelogId ?? undefined} onClose={() => setChangelogId(null)} />}
      </div>
    </LayoutPreviewFrame>
  );
}
