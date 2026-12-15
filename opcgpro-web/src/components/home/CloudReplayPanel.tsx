"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SelectField } from "@/components/ui/FormControls";
import { PillTabList } from "@/components/ui/PillTabList";
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";
import { useRouter } from "next/navigation";
import { importReplayDocument } from "@/data/matchHistoryDB";
import { rememberCloudReplayLink } from "@/data/cloudReplayLink";
import { getCard } from "@/data/CardLoader";
import { HomeRequest } from "@/net/HomeProtocol";
import { eventBus } from "@/net/eventBus";
import type {
  CloudReplayListItem,
  CloudReplayOutcome,
  CloudReplaySharePolicy,
  MsgBase,
  MsgCloudReplayBookmark,
  MsgCloudReplayDelete,
  MsgCloudReplayList,
  MsgCloudReplayLoad,
  MsgCloudReplayShare,
} from "@/types/net";
import styles from "./PlayerCollection.module.css";

interface Props {
  onShowLocal: () => void;
  /** 仅供真实浏览器布局回归使用；正常大厅不传入。 */
  previewItems?: CloudReplayListItem[];
}

type CloudMutationProto =
  | "MsgCloudReplayBookmark"
  | "MsgCloudReplayShare"
  | "MsgCloudReplayDelete";

interface PendingCloudMutation {
  proto: CloudMutationProto;
  requestId: string;
  replayId: string;
  timeoutId: number | null;
}

let requestSequence = 0;
function requestId(operation: string) {
  requestSequence += 1;
  return `cloud-${operation}-${Date.now()}-${requestSequence}`;
}

function leaderLabel(number: string) {
  return getCard(number)?.name || number || "—";
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${(bytes / 1024 / 1024).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function formatTime(timestamp: number) {
  try {
    return new Date(timestamp).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

const POLICY_LABELS: Record<CloudReplaySharePolicy, string> = {
  masked: "全程隐藏手牌",
  final_hands: "仅公开终局手牌",
  full_timeline: "公开完整手牌时间线",
};

export default function CloudReplayPanel({ onShowLocal, previewItems }: Props) {
  const router = useRouter();
  const previewMode = previewItems !== undefined;
  const [items, setItems] = useState<CloudReplayListItem[]>(previewItems ?? []);
  const [loading, setLoading] = useState(!previewMode);
  const [pendingReplay, setPendingReplay] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [opponent, setOpponent] = useState("");
  const [outcome, setOutcome] = useState<"" | CloudReplayOutcome>("");
  const [matchKind, setMatchKind] = useState("");
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [usedBytes, setUsedBytes] = useState(previewMode ? 18 * 1024 * 1024 : 0);
  const [quotaBytes, setQuotaBytes] = useState(previewMode ? 256 * 1024 * 1024 : 0);
  const [retentionDays, setRetentionDays] = useState(90);
  const [maximumReplays, setMaximumReplays] = useState(100);
  const [sharePolicies, setSharePolicies] = useState<Record<string, CloudReplaySharePolicy>>({});
  const [lastShareToken, setLastShareToken] = useState<string | null>(null);
  const [sharedReplayId, setSharedReplayId] = useState("");
  const [sharedToken, setSharedToken] = useState("");
  const latestListRequest = useRef<string | null>(null);
  const latestLoadRequest = useRef<string | null>(null);
  const reviewRequest = useRef<string | null>(null);
  const latestMutationRequest = useRef<PendingCloudMutation | null>(null);

  const refresh = useCallback(() => {
    const id = requestId("list");
    latestListRequest.current = id;
    setLoading(true);
    setFeedback(null);
    const sent = HomeRequest.requestCloudReplays({
      requestId: id,
      opponent: opponent.trim() || undefined,
      outcome: outcome || undefined,
      matchKind: matchKind || undefined,
      bookmarkedOnly,
      offset: 0,
      limit: 50,
    });
    if (!sent) {
      latestListRequest.current = null;
      setLoading(false);
      setFeedback({ type: "error", text: "网络未连接，无法读取云回放。" });
      return;
    }
    window.setTimeout(() => {
      if (latestListRequest.current !== id) return;
      latestListRequest.current = null;
      setLoading(false);
      setFeedback({ type: "error", text: "云回放列表请求超时，请重试。" });
    }, 8_000);
  }, [bookmarkedOnly, matchKind, opponent, outcome]);

  useEffect(() => {
    if (!previewMode) refresh();
  }, []); // 首次进入只请求一次；筛选由玩家点击应用。

  useEffect(() => {
    if (previewMode) return;
    const handler = async (base: MsgBase) => {
      if (base.proto === "MsgCloudReplayList") {
        const message = base as MsgCloudReplayList;
        if (message.requestId !== latestListRequest.current) return;
        latestListRequest.current = null;
        setLoading(false);
        if (message.result !== true) {
          setFeedback({ type: "error", text: message.logStr || "读取云回放失败。" });
          return;
        }
        const nextItems = Array.isArray(message.items) ? message.items : [];
        setItems(nextItems);
        setUsedBytes(Math.max(0, message.usedBytes || 0));
        setQuotaBytes(Math.max(0, message.quotaBytes || 0));
        setRetentionDays(Math.max(1, message.retentionDays || 90));
        setMaximumReplays(Math.max(1, message.maximumReplays || 100));
        setSharePolicies((current) => Object.fromEntries(nextItems.map((item) => [
          item.replayId,
          current[item.replayId] || item.sharePolicy || "masked",
        ])));
        return;
      }

      if (base.proto === "MsgCloudReplayLoad") {
        const message = base as MsgCloudReplayLoad;
        if (message.requestId !== latestLoadRequest.current) return;
        latestLoadRequest.current = null;
        setPendingReplay(null);
        if (message.result !== true || !message.document) {
          const text = message.errorCode === "runtime_missing"
            ? message.logStr || "这局所需的历史运行时尚未归档，暂时无法打开。"
            : message.logStr || "读取云回放失败。";
          setFeedback({ type: "error", text });
          return;
        }
        try {
          const imported = await importReplayDocument(message.document);
          rememberCloudReplayLink(imported.id, message.replayId);
          const query=message.sharedAccess?"?shared=1":message.requestId===reviewRequest.current?"?review=1":"";
          router.push(`/replay/${encodeURIComponent(imported.id)}${query}`);
        } catch {
          setFeedback({ type: "error", text: "云回放内容校验失败，未写入本机历史。" });
        }
        return;
      }

      if (base.proto === "MsgCloudReplayBookmark") {
        const message = base as MsgCloudReplayBookmark;
        const pending = latestMutationRequest.current;
        if (!pending
            || pending.proto !== base.proto
            || pending.requestId !== message.requestId
            || pending.replayId !== message.replayId) return;
        if (pending.timeoutId !== null) window.clearTimeout(pending.timeoutId);
        latestMutationRequest.current = null;
        setPendingReplay(null);
        if (message.result !== true) {
          setFeedback({ type: "error", text: message.logStr || "更新书签失败。" });
          return;
        }
        setItems((current) => current.map((item) => item.replayId === message.replayId
          ? { ...item, bookmarked: message.bookmarked }
          : item));
        return;
      }

      if (base.proto === "MsgCloudReplayShare") {
        const message = base as MsgCloudReplayShare;
        const pending = latestMutationRequest.current;
        if (!pending
            || pending.proto !== base.proto
            || pending.requestId !== message.requestId
            || pending.replayId !== message.replayId) return;
        if (pending.timeoutId !== null) window.clearTimeout(pending.timeoutId);
        latestMutationRequest.current = null;
        setPendingReplay(null);
        if (message.result !== true) {
          setFeedback({ type: "error", text: message.logStr || "更新分享设置失败。" });
          return;
        }
        setItems((current) => current.map((item) => item.replayId === message.replayId
          ? { ...item, shared: message.shared === true, sharePolicy: message.sharePolicy }
          : item));
        if (message.shareToken) {
          setLastShareToken(message.shareToken);
          try {
            await navigator.clipboard.writeText(`${message.replayId}.${message.shareToken}`);
            setFeedback({ type: "success", text: "分享凭证已复制。它只会显示这一次，请妥善保存。" });
          } catch {
            setFeedback({ type: "success", text: "分享已开启，请手动复制下方一次性显示的凭证。" });
          }
        } else {
          setLastShareToken(null);
          setFeedback({ type: "success", text: "分享已关闭，旧凭证立即失效。" });
        }
        return;
      }

      if (base.proto === "MsgCloudReplayDelete") {
        const message = base as MsgCloudReplayDelete;
        const pending = latestMutationRequest.current;
        if (!pending
            || pending.proto !== base.proto
            || pending.requestId !== message.requestId
            || pending.replayId !== message.replayId) return;
        if (pending.timeoutId !== null) window.clearTimeout(pending.timeoutId);
        latestMutationRequest.current = null;
        setPendingReplay(null);
        if (message.result !== true) {
          setFeedback({ type: "error", text: message.logStr || "删除云回放失败。" });
          return;
        }
        setItems((current) => current.filter((item) => item.replayId !== message.replayId));
        setFeedback({ type: "success", text: "云回放已永久删除。" });
      }
    };
    eventBus.on("message", handler);
    return () => {
      eventBus.off("message", handler);
      latestListRequest.current = null;
      latestLoadRequest.current = null;
      const pending = latestMutationRequest.current;
      if (pending?.timeoutId != null) window.clearTimeout(pending.timeoutId);
      latestMutationRequest.current = null;
    };
  }, [previewMode, router]);

  function beginMutation(
    operation: string,
    proto: CloudMutationProto,
    replayId: string,
    send: (id: string) => boolean,
    timeoutMessage: string,
  ) {
    if (pendingReplay) return false;
    const id = requestId(operation);
    const pending: PendingCloudMutation = { proto, requestId: id, replayId, timeoutId: null };
    latestMutationRequest.current = pending;
    setPendingReplay(replayId);
    setFeedback(null);
    if (!send(id)) {
      latestMutationRequest.current = null;
      setPendingReplay(null);
      return false;
    }
    pending.timeoutId = window.setTimeout(() => {
      if (latestMutationRequest.current !== pending) return;
      latestMutationRequest.current = null;
      setPendingReplay(null);
      setFeedback({ type: "error", text: timeoutMessage });
    }, 10_000);
    return true;
  }

  function loadReplay(replayId: string, shareToken?: string, review=false) {
    if (pendingReplay) return;
    const id = requestId("load");
    latestLoadRequest.current = id;
    reviewRequest.current = review ? id : null;
    setPendingReplay(replayId);
    setFeedback(null);
    if (!HomeRequest.loadCloudReplay(id, replayId, shareToken)) {
      latestLoadRequest.current = null;
      setPendingReplay(null);
      setFeedback({ type: "error", text: "网络未连接，无法读取云回放。" });
      return;
    }
    window.setTimeout(() => {
      if (latestLoadRequest.current !== id) return;
      latestLoadRequest.current = null;
      setPendingReplay(null);
      setFeedback({ type: "error", text: "云回放读取超时，请重试。" });
    }, 12_000);
  }

  function loadSharedReplay() {
    const replayId = sharedReplayId.trim();
    const token = sharedToken.trim();
    if (!replayId || !token) {
      setFeedback({ type: "error", text: "请输入回放 ID 和分享凭证。" });
      return;
    }
    loadReplay(replayId, token);
  }

  function toggleBookmark(item: CloudReplayListItem) {
    if (pendingReplay) return;
    if (!beginMutation(
      "bookmark",
      "MsgCloudReplayBookmark",
      item.replayId,
      (id) => HomeRequest.bookmarkCloudReplay(id, item.replayId, !item.bookmarked),
      "更新书签超时，请重试。",
    )) {
      setFeedback({ type: "error", text: "网络未连接，无法更新书签。" });
    }
  }

  function toggleShare(item: CloudReplayListItem) {
    if (pendingReplay) return;
    const policy = sharePolicies[item.replayId] || "masked";
    if (!item.shared && policy === "full_timeline"
        && !confirm("完整时间线会公开双方整局手牌变化。确认生成新的分享凭证？")) return;
    if (!beginMutation(
      "share",
      "MsgCloudReplayShare",
      item.replayId,
      (id) => HomeRequest.shareCloudReplay(id, item.replayId, !item.shared, policy),
      "更新分享设置超时，请重试。",
    )) {
      setFeedback({ type: "error", text: "网络未连接，无法更新分享设置。" });
    }
  }

  function deleteReplay(item: CloudReplayListItem) {
    if (pendingReplay || !confirm("确定永久删除这份云回放？删除后无法恢复，已生成的分享凭证也会失效。")) return;
    if (!beginMutation(
      "delete",
      "MsgCloudReplayDelete",
      item.replayId,
      (id) => HomeRequest.deleteCloudReplay(id, item.replayId),
      "删除云回放超时，请重试。",
    )) {
      setFeedback({ type: "error", text: "网络未连接，无法删除云回放。" });
    }
  }

  return (
    <section data-paper-ui data-cloud-replay-panel aria-label="云端回放" className={styles.scroller}>
      <div className={styles.page + " flex min-h-full flex-col"}>
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-label-sm uppercase tracking-widest text-on-surface-muted">Records · Cloud Replay</p>
        <h2 className="font-display text-headline-lg font-extrabold tracking-tight text-on-surface">云端回放</h2>
          <PillTabList className="mt-2" role="tablist" aria-label="记录来源">
            <button type="button" role="tab" aria-selected="false" onClick={onShowLocal} className={TAB_BASE + " " + TAB_IDLE}>本机</button>
            <button type="button" role="tab" aria-selected="true" className={TAB_BASE + " " + TAB_ACTIVE}>云端</button>
          </PillTabList>
        </div>
        <p className="max-w-full text-right text-xs leading-5 text-on-surface-muted">
          已用 {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}<br />
          默认保留 {retentionDays} 天、最近 {maximumReplays} 局；书签免普通清理但仍受硬配额限制
        </p>
      </div>

      <div data-cloud-replay-filters className="mb-3 grid grid-cols-1 gap-2 rounded-xl border border-outline bg-surface/70 p-3 @[560px]:grid-cols-2 @[900px]:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]">
        <input value={opponent} onChange={(event) => setOpponent(event.target.value)} maxLength={80} placeholder="筛选对手昵称" className="min-h-11 min-w-0 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0" />
        <SelectField aria-label="按结果筛选" value={outcome} onChange={(event) => setOutcome(event.target.value as "" | CloudReplayOutcome)} className="min-h-11 w-full px-0 py-2 text-sm">
          <option value="">全部结果</option><option value="win">胜</option><option value="loss">负</option><option value="draw">平</option>
        </SelectField>
        <SelectField aria-label="按模式筛选" value={matchKind} onChange={(event) => setMatchKind(event.target.value)} className="min-h-11 w-full px-0 py-2 text-sm">
          <option value="">全部模式</option><option value="Ranked">标准排位</option><option value="RankedWild">超限排位</option><option value="CasualStandard">标准休闲</option><option value="Casual">超限休闲</option><option value="Hex">海克斯</option><option value="Friendly">友谊战</option><option value="Bot">AI 对战</option>
        </SelectField>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[8px] border border-outline bg-surface px-3 text-sm text-on-surface transition-colors hover:border-outline-strong"><input type="checkbox" checked={bookmarkedOnly} onChange={(event) => setBookmarkedOnly(event.target.checked)} className="size-4 accent-primary focus:ring-2 focus:ring-primary/15 focus:outline-none" />仅书签</label>
        <button type="button" onClick={refresh} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-on-primary hover:bg-primary-hover">应用筛选</button>
      </div>

      <div data-cloud-replay-shared-access className="mb-3 grid grid-cols-1 gap-2 rounded-xl border border-primary/40 bg-primary-tint/40 p-3 @[640px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <input value={sharedReplayId} onChange={(event) => setSharedReplayId(event.target.value)} maxLength={64} placeholder="别人分享的回放 ID" className="min-h-11 min-w-0 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0" />
        <input value={sharedToken} onChange={(event) => setSharedToken(event.target.value)} maxLength={64} placeholder="分享凭证" className="min-h-11 min-w-0 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0" />
        <button type="button" onClick={loadSharedReplay} disabled={pendingReplay !== null} className="min-h-11 rounded-lg border border-primary px-4 text-sm font-bold text-primary disabled:opacity-50">打开分享</button>
      </div>

      <div className="min-h-6" aria-live="polite">
        {feedback && <p role={feedback.type === "error" ? "alert" : "status"} className={`mb-2 break-words text-xs ${feedback.type === "error" ? "text-error" : "text-success"}`}>{feedback.text}</p>}
        {lastShareToken && <code className="mb-2 block max-w-full select-all overflow-x-auto break-all rounded border border-outline bg-surface-subtle p-2 text-xs text-on-surface">{lastShareToken}</code>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {loading ? <p className="py-12 text-center text-sm text-on-surface-muted">加载云回放中…</p>
          : items.length === 0 ? <p className="py-12 text-center text-sm text-on-surface-muted">暂无符合条件的新完成对局；旧本机记录不会自动上传</p>
          : <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li data-cloud-replay-item key={item.replayId} className="rounded-xl border border-outline bg-surface p-3 hover:border-primary/60">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <button type="button" disabled={pendingReplay !== null} onClick={() => loadReplay(item.replayId)} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-50">
                    <span className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-bold ${item.isDraw ? "bg-primary/15 text-primary" : item.winnerIsMe ? "bg-warning/15 text-warning" : "bg-surface-subtle text-on-surface"}`}>{item.isDraw ? "平" : item.winnerIsMe ? "胜" : "负"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-on-surface"><span className="text-primary">{leaderLabel(item.myLeader)}</span><span className="mx-1.5 text-on-surface-muted">vs</span><span className="text-error">{leaderLabel(item.opponentLeader)}</span></span>
                      <span className="mt-0.5 block truncate text-xs text-on-surface-muted">对手 {item.opponentName || "—"} · {item.turnCount} 回合 · {formatTime(item.startedAt)}</span>
                    </span>
                    <span className="text-sm text-primary">{pendingReplay === item.replayId ? "读取中…" : "▶ 回放"}</span>
                  </button>
                  <button type="button" aria-label={item.bookmarked ? "取消书签" : "添加书签"} onClick={() => toggleBookmark(item)} disabled={pendingReplay !== null} className="flex h-11 min-w-11 items-center justify-center rounded-lg border border-outline text-lg text-warning disabled:opacity-50">{item.bookmarked ? "★" : "☆"}</button>
                  <button type="button" aria-label="永久删除云回放" onClick={() => deleteReplay(item)} disabled={pendingReplay !== null} className="flex h-11 min-w-11 items-center justify-center rounded-lg border border-outline text-error disabled:opacity-50">✕</button>
                </div>
                {!previewMode && !["Hex","Tournament"].includes(item.matchKind) && <button type="button"
                  disabled={pendingReplay!==null} onClick={()=>loadReplay(item.replayId,undefined,true)}
                  className="mt-2 min-h-11 w-full rounded-lg border border-primary px-3 text-sm font-bold text-primary disabled:opacity-50">
                  关键决策 · 模拟续局与 AI 分析
                </button>}
                <div className="mt-2 grid grid-cols-1 gap-2 border-t border-outline pt-2 @[640px]:grid-cols-[minmax(0,1fr)_auto]">
                  <SelectField aria-label="分享手牌策略" value={sharePolicies[item.replayId] || item.sharePolicy} disabled={item.shared || pendingReplay !== null} onChange={(event) => setSharePolicies((current) => ({ ...current, [item.replayId]: event.target.value as CloudReplaySharePolicy }))} className="min-h-11 w-full min-w-0 px-0 py-2 text-sm disabled:opacity-60">
                    {(Object.keys(POLICY_LABELS) as CloudReplaySharePolicy[]).map((policy) => <option key={policy} value={policy}>{POLICY_LABELS[policy]}</option>)}
                  </SelectField>
                  <button type="button" onClick={() => toggleShare(item)} disabled={pendingReplay !== null} className={`min-h-11 rounded-lg border px-4 text-sm font-bold disabled:opacity-50 ${item.shared ? "border-error/50 text-error" : "border-success/50 text-success"}`}>{item.shared ? "关闭分享" : "生成分享凭证"}</button>
                </div>
                <p className="mt-2 text-[11px] text-on-surface-muted">{formatBytes(item.sizeBytes)} · {item.feedbackCount > 0 ? `已关联 ${item.feedbackCount} 条反馈 · ` : ""}{item.shared ? `分享中：${POLICY_LABELS[item.sharePolicy]}` : "未分享"}</p>
              </li>
            ))}
          </ul>}
      </div>
      </div>
    </section>
  );
}
