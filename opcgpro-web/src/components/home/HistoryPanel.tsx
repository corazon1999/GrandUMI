"use client";

import port from "./Campaign.module.css";
import styles from "./PlayerCollection.module.css";
import PlayerName from "@/components/ui/PlayerName";

import { useEffect, useState, useCallback, useRef, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import {
  listMeta,
  deleteMatch,
  clearAll,
  getSnapshots,
  importReplayDocument,
  type MatchMeta,
} from "@/data/matchHistoryDB";
import {
  ReplayFileError,
  createReplayDocument,
  createReplayFilename,
  parseReplayText,
  serializeReplayDocument,
  validateReplayFileSize,
} from "@/data/matchReplayFile";
import { getCard } from "@/data/CardLoader";
import { getMatchOpeningLabels } from "@/data/matchHistoryOpening";
import { useLanguage } from "@/i18n/LanguageProvider";
import CloudReplayPanel from "./CloudReplayPanel";
import { PillTabList } from "@/components/ui/PillTabList";
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE, BTN_SECONDARY } from "@/components/ui/SiteChrome";
import { Trash2, Upload } from "lucide-react";

function fmtTime(ts: number, locale: string): string {
  try {
    return new Date(ts).toLocaleString(locale, {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function leaderLabel(num: string): string {
  if (!num) return "—";
  const card = getCard(num);
  return card?.name ? card.name : num;
}

export default function HistoryPanel() {
  const { locale, t } = useLanguage();
  const router = useRouter();
  const [list, setList] = useState<MatchMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [source, setSource] = useState<"local" | "cloud">("local");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setList(await listMeta());
    } catch {
      setList([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleDelete = async (id: string) => {
    await deleteMatch(id).catch(() => {});
    refresh();
  };

  const handleClear = async () => {
    if (!confirm(t("确定清空全部对局记录？此操作不可恢复。"))) return;
    await clearAll().catch(() => {});
    refresh();
  };

  const handleChooseImport = () => {
    if (importing) return;
    setFeedback(null);
    if (fileInputRef.current) {
      // 清空 value 后，同一个文件无需改名即可连续选择。
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    // 选择后立即复位；失败时也允许再次选择同一个修正后的文件。
    event.currentTarget.value = "";
    if (!file) return;

    setImporting(true);
    setFeedback(null);
    try {
      validateReplayFileSize(file.size);
      const replay = parseReplayText(await file.text());
      const imported = await importReplayDocument(replay);
      await refresh();
      setFeedback({
        type: "success",
        text: `导入成功：${imported.myName || "我方"} vs ${imported.opponentName || "对手"}`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        text: error instanceof ReplayFileError
          ? error.message
          : "导入回放失败，请确认浏览器允许本地存储后重试。",
      });
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async (meta: MatchMeta) => {
    if (exportingId) return;
    setExportingId(meta.id);
    setFeedback(null);
    try {
      const snapshots = await getSnapshots(meta.id);
      if (!snapshots || snapshots.length === 0) {
        throw new ReplayFileError("无法导出回放：未找到完整快照");
      }
      const replay = createReplayDocument(meta, snapshots);
      const text = serializeReplayDocument(replay);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = createReplayFilename(meta);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setFeedback({ type: "success", text: "回放文件已导出。" });
    } catch (error) {
      setFeedback({
        type: "error",
        text: error instanceof ReplayFileError
          ? error.message
          : "导出回放失败，请稍后重试。",
      });
    } finally {
      setExportingId(null);
    }
  };

  if (source === "cloud") {
    return <CloudReplayPanel onShowLocal={() => setSource("local")} />;
  }

  return (
    <section data-paper-ui className={styles.scroller} aria-label="对局记录">
      <div className={styles.page + " flex min-h-full flex-col"}>
      <div className="mb-3 flex flex-col items-stretch gap-3 @[640px]:mb-4 @[640px]:flex-row @[640px]:flex-wrap @[640px]:items-start">
        <div className="min-w-0 flex-1">
          <p className="text-label-sm uppercase tracking-widest text-on-surface-muted">Records · Match History</p>
          <h1 className={port.heading + " text-headline-md @[640px]:text-headline-lg"}>对局记录</h1>
          <PillTabList className="mt-2" role="tablist" aria-label="记录来源">
            <button type="button" role="tab" aria-selected="true" className={TAB_BASE + " " + TAB_ACTIVE}>本机</button>
            <button type="button" role="tab" aria-selected="false" onClick={() => setSource("cloud")} className={TAB_BASE + " " + TAB_IDLE}>云端</button>
          </PillTabList>
          <p className="mt-1 text-xs text-on-surface-muted">仅保存在本设备浏览器，最多保留最近 30 局</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 @[640px]:ml-auto @[640px]:w-auto @[640px]:shrink-0 @[640px]:justify-end">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label="选择回放文件"
            onChange={handleImport}
          />
          <button
            type="button"
            onClick={handleChooseImport}
            disabled={importing}
            aria-busy={importing}
            className={BTN_SECONDARY + " flex-1 @[640px]:flex-none"}
          >
            <Upload aria-hidden="true" className="size-4 shrink-0" />
            {importing ? "导入中…" : t("导入")}
          </button>
          {list.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className={BTN_SECONDARY + " flex-1 hover:border-error hover:text-error @[640px]:flex-none"}
            >
              <Trash2 aria-hidden="true" className="size-4 shrink-0" />
              清空
            </button>
          )}
        </div>
      </div>

      <div className="min-h-5" aria-live="polite" aria-atomic="true">
        {feedback && (
          <p
            role={feedback.type === "error" ? "alert" : "status"}
            className={`mb-2 text-xs ${feedback.type === "error" ? "text-error" : "text-success"}`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="py-12 text-center text-sm text-on-surface-muted">加载中…</p>
        ) : list.length === 0 ? (
          <p className="py-12 text-center text-sm text-on-surface-muted">
            暂无对局记录，打一局后会出现在这里
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map((m) => {
              const openingLabels = getMatchOpeningLabels(m);
              return (
                <li
                  key={m.id}
                  className="group flex flex-col gap-2 rounded-xl border border-outline bg-surface px-2 py-2 transition-colors hover:border-primary/60 @[640px]:flex-row @[640px]:items-center @[640px]:gap-3 @[640px]:px-4 @[640px]:py-3"
                >
                  <button
                    type="button"
                    onClick={() => router.push(`/replay/${encodeURIComponent(m.id)}`)}
                    className="flex min-h-11 w-full min-w-0 items-center gap-3 text-left @[640px]:flex-1"
                    title="点击观看回放"
                  >
                    <span
                      className={`shrink-0 rounded-md px-2 py-1 text-xs font-bold ${
                        m.isDraw
                          ? "bg-primary/15 text-primary"
                          : m.winnerIsMe
                          ? "bg-warning/15 text-warning"
                          : "bg-surface-subtle/60 text-on-surface-muted"
                      }`}
                    >
                      {m.isDraw ? "平" : m.winnerIsMe ? "胜" : "负"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-on-surface">
                        <span className="text-primary">{leaderLabel(m.myLeader)}</span>
                        <span className="mx-1.5 text-on-surface-muted">vs</span>
                        <span className="text-error">{leaderLabel(m.opponentLeader)}</span>
                      </p>
                      <p className="mt-0.5 truncate text-xs text-on-surface-muted">
                        对手 <PlayerName name={m.opponentName || "—"} /> · {m.turnCount} 回合 · {fmtTime(m.startedAt, locale)}
                      </p>
                      {openingLabels.length > 0 && (
                        <div className="mt-1 flex min-w-0 flex-wrap gap-1" aria-label="开局结果">
                          {openingLabels.map((label) => (
                            <span
                              key={label}
                              className="max-w-full rounded border border-outline bg-surface-subtle/80 px-1.5 py-0.5 text-[11px] leading-4 text-on-surface"
                            >
                              {label}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="shrink-0 text-sm text-on-surface-muted transition-colors group-hover:text-primary">
                      ▶ <span className="hidden @[640px]:inline">回放</span>
                    </span>
                  </button>
                  {/* 窄屏把两个行内操作收到主行下方，避免和标题抢宽度。 */}
                  <div className="flex shrink-0 items-center justify-end gap-1 border-t border-outline/60 pt-1 @[640px]:border-0 @[640px]:pt-0">
                    <button
                      type="button"
                      onClick={() => handleExport(m)}
                      disabled={exportingId !== null}
                      className="flex h-11 min-w-11 flex-1 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-sm text-on-surface-muted transition-colors hover:bg-surface-subtle hover:text-primary disabled:cursor-wait disabled:opacity-50 @[640px]:flex-none @[640px]:gap-1.5 @[640px]:px-3"
                      title="导出此回放"
                      aria-label={`导出与 ${m.opponentName || "对手"} 的回放`}
                      aria-busy={exportingId === m.id}
                    >
                      <span aria-hidden="true">⇩</span>
                      <span>
                        {exportingId === m.id ? "导出中…" : t("导出")}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m.id)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm text-on-surface-muted transition-colors hover:bg-surface-subtle hover:text-error"
                      title="删除此记录"
                      aria-label={`删除与 ${m.opponentName || "对手"} 的记录`}
                    >
                      ✕
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      </div>
    </section>
  );
}
