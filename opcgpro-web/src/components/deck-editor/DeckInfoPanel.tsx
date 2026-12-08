"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { AnimatePresence } from "framer-motion";
import { useDeckStore, UNLIMITED_COPY_CARDS, type DeckEntry } from "@/store/deckStore";
import { useNetStore } from "@/store/netStore";
import { saveDeck, loadAllDecks, loadDeck, deleteDeck, nextDeckName, exportDeckString, importDeckString, getSelectedDeckName, setSelectedDeckName, subscribeDecksUpdated, type SavedDeck } from "@/data/DeckMapper";
import { HomeRequest } from "@/net/HomeProtocol";
import type { CardData } from "@/types/card";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";
import { parseCardColors, primaryDisplayColor, COLOR_STYLES } from "@/lib/colorMap";
import { DECK_IMAGE_PORTRAIT_COLUMNS, downloadGeneratedDeckImage, generateDeckImage } from "@/lib/deckImageExport";
import { MOBILE_VIEWPORT_QUERY } from "@/lib/layoutSettings";
import CardHoverPreview, { type HoverInfo } from "./CardHoverPreview";
import SimulatePanel from "./SimulatePanel";
import { ArrowLeftRight, BarChart3, Bookmark, BookOpen, CheckCircle2, Copy, Download, Eye, Images, List, Printer, Save, Share2, ShieldCheck, ArrowDownUp, X } from "lucide-react";
import { ArtworkPicker, DeckArt, DeckBreakdown, ExportTabs, ProxySheets, type ExportTab } from "./DeckTools";
import { formatIssues, shareDeckUrl, type CardLanguage } from "./builderRules";
import ui from "./Builder.module.css";
import CardInfoPanel from "@/components/game/CardInfoPanel";
import Modal from "@/components/ui/Modal";
import { BTN_PRIMARY, BTN_SECONDARY, EMPTY, FIELD_UNDERLINE } from "@/components/ui/SiteChrome";
import ChangeLeaderModal from "./ChangeLeaderModal";

const HOVER_DELAY = 180;
const TOUCH_LONG_PRESS_DELAY = 500;
const TOUCH_MOVE_TOLERANCE = 10;
const TOUCH_CLICK_SUPPRESS_DURATION = 1000;
const PORTRAIT_PREVIEW_FIT_ROWS = 5;

type SaveState = "idle" | "saved" | "error";
type ImageExportState = "idle" | "exporting" | "error";

interface DeckImagePreview {
  url: string;
  filename: string;
  width: number;
  height: number;
  portrait: boolean;
  scroll: boolean;
}

/*
 * 参考稿把「文本代码 / 图片 / 打印」拆成三个独立弹窗，宽度与眉标各不相同。
 * 本地用一个弹窗按标签切换内容，所以这里把三项规格收在一张表里，随标签联动。
 */
const EXPORT_TAB_META: Record<ExportTab, { size: "w740" | "w820" | "w880"; eyebrow: string }> = {
  text: { size: "w740", eyebrow: "DECK EXPORT · TEXT" },
  image: { size: "w820", eyebrow: "DECK EXPORT · IMAGE" },
  print: { size: "w880", eyebrow: "DECK EXPORT · PRINT" },
};

export default function DeckInfoPanel({
  initialName,
  language,
  languageSlot,
  mobileHidden = false,
  onPickLeader,
}: {
  initialName?: string;
  language: CardLanguage;
  languageSlot?: ReactNode;
  mobileHidden?: boolean;
  onPickLeader: () => void;
}) {
  useCardArtVersion();
  const [tool, setTool] = useState<"art" | "io" | "stats" | "share" | "preview" | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [exportTab, setExportTab] = useState<ExportTab>("text");
  const [leaderPickerOpen, setLeaderPickerOpen] = useState(false);
  const extended = useDeckStore(state => state.filterShowSub1);
  const loggedIn = useNetStore((s) => s.loggedIn);
  const { leader, entries, totalCards, isValid, removeCard, addCard, clearDeck, setLeader, getMainSize, notice, clearNotice } =
    useDeckStore();
  const [deckName, setDeckName]     = useState(initialName ?? "");
  const [saveState, setSaveState]   = useState<SaveState>("idle");
  const [showLoad, setShowLoad]     = useState(false);
  const [savedDecks, setSavedDecks] = useState<Record<string, SavedDeck>>({});
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [exportText, setExportText] = useState("");
  const [importText, setImportText] = useState("");
  const [importMsg, setImportMsg]   = useState<string | null>(null);
  const [copied, setCopied]         = useState(false);
  const [imageExportState, setImageExportState] = useState<ImageExportState>("idle");
  const [imagePreview, setImagePreview] = useState<DeckImagePreview | null>(null);
  const [showCardArt, setShowCardArt] = useState(true);
  const [showCardCount, setShowCardCount] = useState(true);
  const [imageCopied, setImageCopied] = useState(false);
  const previewButton = useRef<HTMLButtonElement>(null);
  /** 一图流预览用的是原生 <dialog>，靠 ref 调 showModal/close。 */
  const previewDialog = useRef<HTMLDialogElement>(null);
  const imagePreviewUrl             = useRef<string | null>(null);
  const noticeTimer                 = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hover, setHover]           = useState<HoverInfo | null>(null);
  const [modal, setModal]           = useState<CardData | null>(null);
  const hoverTimer                  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const total = totalCards();

  // 监听卡池点击派发的飞入动画：将右栏卡面平滑飞入左侧卡组网格对应卡位。
  useEffect(() => {
    const onFly = (event: Event) => {
      const detail = (event as CustomEvent<{ number: string; src: string; fromRect: DOMRect; isLeader?: boolean }>).detail;
      if (!detail?.fromRect || !detail.src) return;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

      requestAnimationFrame(() => {
        const targetEl = detail.isLeader
          ? (document.querySelector<HTMLElement>("[data-deck-leader-slot]") ??
            document.querySelector<HTMLElement>("[data-deck-editor-panel] section"))
          : (document.querySelector<HTMLElement>(`[data-deck-card-number="${CSS.escape(detail.number)}"] [data-deck-card-art]`) ??
            document.querySelector<HTMLElement>("[data-deck-card-grid]"));
        if (!targetEl) return;

        const toRect = targetEl.getBoundingClientRect();
        if (toRect.width === 0 || toRect.height === 0) return;

        const flyer = document.createElement("img");
        flyer.src = detail.src;
        flyer.alt = "";
        flyer.setAttribute("aria-hidden", "true");
        Object.assign(flyer.style, {
          position: "fixed",
          left: `${detail.fromRect.left}px`,
          top: `${detail.fromRect.top}px`,
          width: `${detail.fromRect.width}px`,
          height: `${detail.fromRect.height}px`,
          objectFit: "contain",
          borderRadius: "8px",
          pointerEvents: "none",
          zIndex: "95",
          boxShadow: "0 16px 36px -8px rgba(23, 19, 27, 0.42)",
          transformOrigin: "top left",
          willChange: "transform, opacity",
        });
        document.body.appendChild(flyer);

        const dx = toRect.left - detail.fromRect.left;
        const dy = toRect.top - detail.fromRect.top;
        const sx = Math.max(0.25, toRect.width / Math.max(1, detail.fromRect.width));
        const sy = Math.max(0.25, toRect.height / Math.max(1, detail.fromRect.height));

        const anim = flyer.animate(
          [
            { transform: "translate3d(0, 0, 0) scale(1, 1)", opacity: 0.96 },
            { transform: `translate3d(${dx * 0.55}px, ${dy * 0.55 - 18}px, 0) scale(${(1 + sx) / 2}, ${(1 + sy) / 2})`, opacity: 0.95, offset: 0.55 },
            { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, opacity: 0.25 },
          ],
          { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
        );
        anim.finished.catch(() => {}).finally(() => {
          flyer.remove();
          targetEl.animate(
            [
              { transform: detail.isLeader ? "scale(1.12)" : "scale(1.06)" },
              { transform: "scale(1)" },
            ],
            { duration: 220, easing: "ease-out" },
          );
          if (detail.isLeader) {
            document.querySelector<HTMLElement>("[data-deck-leader-slot]")?.animate(
              [
                { boxShadow: "0 0 0 2px rgba(255,255,255,0.85)" },
                { boxShadow: "0 0 0 0 rgba(255,255,255,0)" },
              ],
              { duration: 320, easing: "ease-out" },
            );
          }
        });
      });
    };
    window.addEventListener("grandumi:deck-fly", onFly);
    return () => window.removeEventListener("grandumi:deck-fly", onFly);
  }, []);

  // info notice（自动移除卡牌提示）3秒后清除
  useEffect(() => {
    if (!notice || notice.type !== "info") return;
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => clearNotice(), 3000);
    return () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); };
  }, [notice, clearNotice]);

  // 加载已有卡组列表
  useEffect(() => {
    const refresh = () => setSavedDecks(loadAllDecks());
    refresh();
    return subscribeDecksUpdated(refresh);
  }, []);

  // 首页草稿使用预先查重的名称，普通新建和已保存卡组沿用各自的命名方式。
  useEffect(() => {
    if (initialName) return;
    const isNew = new URLSearchParams(window.location.search).get("new") === "1";
    if (isNew) {
      setDeckName(nextDeckName());
    } else {
      const sel = getSelectedDeckName();
      if (sel) setDeckName(sel);
    }
  }, [initialName]);

  // 卡组条目变化时，若悬停的卡牌已不在卡组中则清除预览
  useEffect(() => {
    if (!hover) return;
    if (!entries.some((e) => e.card.number === hover.card.number)) {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      setHover(null);
    }
  }, [entries, hover]);

  useEffect(() => () => {
    if (imagePreviewUrl.current) URL.revokeObjectURL(imagePreviewUrl.current);
  }, []);

  useEffect(() => {
    const dialog = previewDialog.current;
    if (!imagePreview || !dialog || dialog.open) return;
    // 打开预览前恢复触发按钮的焦点，关闭后由浏览器自动还原。
    previewButton.current?.focus({ preventScroll: true });
    dialog.showModal();
  }, [imagePreview]);

  const handleNew = () => {
    clearDeck();
    clearNotice();
    setDeckName(nextDeckName());
    setShowLoad(false);
  };

  const doSave = (name: string) => {
    try {
      const cards = entries.flatMap((e) => Array(e.count).fill(e.card) as CardData[]);
      const saved = saveDeck(name, leader!, cards);
      if (loggedIn) {
        if (!HomeRequest.saveDeck(saved)) throw new Error("云端同步请求发送失败");
      } else {
        setSelectedDeckName(name);
      }
      setSavedDecks(loadAllDecks());
      setSaveState("saved");
      setTimeout(() => setSaveState("idle"), 2000);
    } catch {
      setSaveState("error");
      setTimeout(() => setSaveState("idle"), 2000);
    }
  };

  const handleSave = () => {
    if (!isValid()) return;
    const name = deckName.trim() || nextDeckName();
    setDeckName(name);
    doSave(name);
  };

  const handleLoad = (name: string) => {
    const result = loadDeck(name);
    if (!result) return;
    clearDeck();
    setLeader(result.leader);
    // 把卡组里的卡片逐张加入 store
    const { addCard } = useDeckStore.getState();
    result.cards.forEach((c) => addCard(c));
    if (!loggedIn) setSelectedDeckName(name);
    setDeckName(name);
    setShowLoad(false);
  };

  const handleDelete = (name: string) => {
    deleteDeck(name);
    if (loggedIn) HomeRequest.deleteDeck(name);
    else if (getSelectedDeckName() === name) setSelectedDeckName(null);
    setSavedDecks(loadAllDecks());
  };

  const handleExport = () => {
    if (!leader) {
      setExportText("⚠ 请先选择领航卡再导出");
    } else {
      const cards = entries.flatMap((e) => Array(e.count).fill(e.card) as CardData[]);
      setExportText(exportDeckString(leader, cards, deckName));
    }
    setShowExport(true);
    setShowImport(false);
    setShowLoad(false);
    setCopied(false);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleImageExport = async () => {
    if (!leader || entries.length === 0 || imageExportState === "exporting") return;
    setImageExportState("exporting");
    try {
      const portrait = window.matchMedia(MOBILE_VIEWPORT_QUERY).matches;
      const generated = await generateDeckImage({ deckName, leader, entries, portrait });
      if (!previewButton.current) return;
      const url = URL.createObjectURL(generated.blob);
      if (imagePreviewUrl.current) URL.revokeObjectURL(imagePreviewUrl.current);
      imagePreviewUrl.current = url;
      setImagePreview({
        url,
        filename: generated.filename,
        width: generated.width,
        height: generated.height,
        portrait,
        scroll: portrait && entries.length > DECK_IMAGE_PORTRAIT_COLUMNS * PORTRAIT_PREVIEW_FIT_ROWS,
      });
      setImageExportState("idle");
    } catch (error) {
      console.error("导出卡组一图流失败", error);
      setImageExportState("error");
      window.setTimeout(() => setImageExportState("idle"), 3000);
    }
  };

  const closeImagePreview = () => {
    if (imagePreviewUrl.current) URL.revokeObjectURL(imagePreviewUrl.current);
    imagePreviewUrl.current = null;
    setImagePreview(null);
  };

  const handleImageDownload = () => {
    if (!imagePreview) return;
    downloadGeneratedDeckImage(imagePreview.url, imagePreview.filename);
  };

  const handleImportApply = () => {
    const { leader: lead, cards, skipped } = importDeckString(importText);
    if (!lead || lead.type !== "Leader" || lead.playability === "pending") {
      setImportMsg("请检查卡组码中的领袖卡。");
      return;
    }
    clearDeck();
    if (lead) setLeader(lead);
    const { addCard: add } = useDeckStore.getState();
    cards.forEach((c) => add(c));
    const added = useDeckStore.getState().totalCards();
    const omitted = skipped + cards.length - added;
    setImportMsg("已导入 " + added + " 张主卡" + (omitted ? "，跳过 " + omitted + " 张无效或不兼容的卡牌" : ""));
    setTimeout(() => { setShowImport(false); setImportText(""); setImportMsg(null); }, 1800);
  };

  const handleMouseEnter = useCallback((card: CardData, rect: DOMRect, currentSprite: string) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHover({ card, rect, currentSprite }), HOVER_DELAY);
  }, []);

  const handleMouseLeave = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setHover(null);
  }, []);

  const mainSize = getMainSize();
  const issues = formatIssues(leader, entries, extended);
  if (!leader) issues.unshift("请选择一位领袖。");
  if (total !== mainSize) issues.push("主卡组有 " + total + "/" + mainSize + " 张牌。");
  const valid = isValid() && issues.length === 0;
  const shareUrl = tool === "share" && leader ? shareDeckUrl(deckName, leader, entries, extended) : "";
  const toggle = (next: typeof tool) => {
    handleMouseLeave();
    setTool(tool === next ? null : next);
    setCopied(false);
    setShowLoad(false);
    setShowExport(false);
    setShowImport(false);
  };
  const preview = (card: CardData) => { handleMouseLeave(); setModal(card); };
  const openLeaderPicker = () => { handleMouseLeave(); setLeaderPickerOpen(true); };
  // 费用曲线（1..8+）与阵营/颜色统计，直接供左侧 Stitch 统计卡片实时展示
  const costBuckets = [1, 2, 3, 4, 5, 6, 7, 8] as const;
  const bucketCounts = costBuckets.map((cost) => ({
    label: cost === 8 ? "8+" : String(cost),
    count: entries.reduce((sum, entry) => {
      const c = entry.card.cost ?? 0;
      return (cost === 8 ? c >= 8 : c === cost || (cost === 1 && c === 0)) ? sum + entry.count : sum;
    }, 0),
  }));
  const peakBucket = Math.max(1, ...bucketCounts.map((b) => b.count));
  const typeCounts = {
    Character: entries.filter((e) => e.card.type === "Character").reduce((n, e) => n + e.count, 0),
    Event: entries.filter((e) => e.card.type === "Event").reduce((n, e) => n + e.count, 0),
    Stage: entries.filter((e) => e.card.type === "Stage").reduce((n, e) => n + e.count, 0),
  };
  const colorTotals = new Map<string, number>();
  for (const entry of entries) {
    const c = primaryDisplayColor(entry.card.color);
    colorTotals.set(c, (colorTotals.get(c) ?? 0) + entry.count);
  }
  const colorBreakdown = Array.from(colorTotals.entries()).sort((a, b) => b[1] - a[1]);
  const leaderColors = leader ? parseCardColors(leader.color) : [];

  return (
    <>
      {/* 1) TOP DECK WORKSPACE BAR (col-span-12) */}
      <section
        aria-label="卡组状态与操作栏"
        data-deck-toolbar-actions
        className="lg:col-span-12 rounded-[12px] border border-outline bg-surface p-5 shadow-sm"
      >
        <div className="flex flex-col justify-between gap-gutter-md lg:flex-row lg:items-end">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="font-label text-label-sm uppercase tracking-widest text-on-surface-muted">DECK BUILDER · EDITOR</span>
            <div className="flex flex-wrap items-baseline gap-3">
              <label className="min-w-0">
                <span className="sr-only">卡组名称</span>
                <input
                  type="text"
                  maxLength={80}
                  aria-label="卡组名称"
                  placeholder="未命名卡组"
                  value={deckName}
                  onChange={(e) => setDeckName(e.target.value)}
                  className="w-full min-w-0 max-w-full border-0 border-b border-transparent bg-transparent p-0 font-display text-headline-lg font-extrabold tracking-tight text-on-surface outline-none transition-colors focus:border-primary"
                />
              </label>
              <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                {leader ? `赛制 · ${extended ? "超限" : "标准"} · ${leader.number}` : `赛制 · ${extended ? "超限" : "标准"}`}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {languageSlot}
            <div className="inline-flex items-center gap-2.5 rounded-[6px] border border-outline bg-surface-background px-3.5 py-1.5">
              <b aria-live="polite" className="font-mono text-headline-md font-bold text-primary tabular-nums">
                {total}/{mainSize}
              </b>
              <span
                className={
                  "inline-flex items-center gap-1 rounded-[4px] border bg-surface px-2 py-0.5 text-label-sm " +
                  (valid ? "border-success/40 text-success" : "border-error/40 text-error")
                }
                data-valid={valid}
              >
                {valid && <CheckCircle2 size={14} aria-hidden="true" />}
                {valid ? (extended ? "超限 · 可对战" : "已满编 · 可对战") : "× 无效卡组"}
              </span>
            </div>

            <button type="button" onClick={() => toggle("stats")} aria-pressed={tool === "stats"} className={BTN_SECONDARY}>
              <BarChart3 size={16} aria-hidden="true" className="text-on-surface-muted" />
              构筑统计
            </button>            <button type="button" onClick={() => toggle("art")} aria-pressed={tool === "art"} className={BTN_SECONDARY}>
              <Images size={16} aria-hidden="true" className="text-on-surface-muted" />
              卡面异画
            </button>

            <button type="button" onClick={() => toggle("io")} aria-expanded={tool === "io"} className={BTN_SECONDARY}>
              <ArrowDownUp size={16} aria-hidden="true" className="text-on-surface-muted" />
              导入/导出
            </button>
            <button type="button" onClick={() => toggle("share")} disabled={!leader || total === 0 || total > mainSize} className={BTN_SECONDARY}>
              <Share2 size={16} aria-hidden="true" className="text-on-surface-muted" />
              分享
            </button>
            <button type="button" onClick={() => setPrintOpen(true)} disabled={!leader || total === 0 || total > mainSize} className={BTN_SECONDARY}>
              <Printer size={16} aria-hidden="true" className="text-on-surface-muted" />打印</button>
            <button
              onClick={handleImageExport}
              ref={previewButton}
              type="button"
              aria-haspopup="dialog"
              aria-busy={imageExportState === "exporting"}
              disabled={!leader || entries.length === 0 || imageExportState === "exporting"}
              className={BTN_SECONDARY}
            >
              <Eye size={16} aria-hidden="true" className="text-on-surface-muted" />
              {imageExportState === "exporting" ? "正在生成…" : imageExportState === "error" ? "生成失败" : "预览"}
            </button>
            <button
              type="button"
              onClick={handleSave} disabled={!valid}
              className={BTN_PRIMARY + " gap-1.5 px-5 " + ui.save}
              title={loggedIn ? "保存到账号" : "保存到此浏览器"}
            >
              <Save size={16} aria-hidden="true" />
              {saveState === "saved" ? "已保存" : saveState === "error" ? "保存失败" : "保存卡组"}
            </button>
          </div>
        </div>

        {issues.length > 0 && (
          <div role="status" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 rounded-[8px] border border-error/25 bg-error/5 px-3 py-2 text-label-sm text-error">
            {issues.map((issue) => <span key={issue}>{issue}</span>)}
          </div>
        )}
        {notice?.type === "info" && (
          <p role="status" className="mt-3 rounded-[8px] border border-primary/25 bg-primary-tint px-3 py-2 text-label-sm text-primary">
            {notice.message}
          </p>
        )}
      </section>

      {/* 2) LEFT COLUMN (lg:col-span-5): Leader + Cost Curve/Stats + Grouped Deck List */}
      <div
        data-deck-editor-panel
        aria-label="卡组"
        className={`lg:col-span-5 flex-col gap-gutter-md ${mobileHidden ? "hidden lg:flex" : "flex"}`}
      >
        {/* (1) PROMINENT LEADER CARD */}
        <section aria-label="已选定领袖" data-deck-leader-slot className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm">
          {leader ? (
            <div className="flex items-start gap-4">
              <button
                type="button"
                onClick={() => preview(leader)}
                title={leader.name}
                className="physical-card relative w-28 shrink-0 overflow-hidden rounded-[8px] border border-primary bg-surface p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="mb-1 flex h-1.5 w-full overflow-hidden rounded-[4px]">
                  {(leaderColors.length > 0 ? leaderColors : [primaryDisplayColor(leader.color)]).map((c) => (
                    <span key={c} className={`flex-1 ${(COLOR_STYLES[c] ?? COLOR_STYLES["紫"]).bg}`} />
                  ))}
                </div>
                <div className="relative aspect-[5/7] overflow-hidden rounded-[4px] bg-surface-subtle">
                  <DeckArt card={leader} language={language} />
                  <div className="foil-sheen pointer-events-none absolute inset-0" />
                  <span className="absolute left-1 top-1 rounded-[4px] bg-primary px-1.5 py-0.5 font-mono text-[10px] font-bold text-on-primary">LEADER</span>
                </div>
              </button>

              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-[4px] border border-outline bg-surface-background px-2 py-0.5 font-label text-label-sm text-primary">
                    <ShieldCheck size={14} aria-hidden="true" />
                    领袖已选定
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">卡号 {leader.number}</span>
                </div>

                <div>
                  <h2 className="truncate font-display text-headline-md text-on-surface" title={leader.name}>{leader.name}</h2>
                  <p className="mt-0.5 text-body-sm text-on-surface-muted">
                    颜色：{leader.color} · 生命值 {leader.cost || 5} · 力量 {leader.power || "—"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {leaderColors.map((c) => (
                    <span key={c} className="inline-flex items-center gap-1 rounded-full border border-outline bg-surface-background px-2 py-0.5 font-label text-label-sm text-on-surface">
                      <span className={`size-2 rounded-full ${(COLOR_STYLES[c] ?? COLOR_STYLES["紫"]).bg}`} />
                      {c}
                    </span>
                  ))}
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={openLeaderPicker}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-outline bg-surface px-3 py-1.5 text-label-sm text-on-surface transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <ArrowLeftRight size={15} className="text-on-surface-muted" aria-hidden="true" />
                    更换领袖
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <button
                type="button"
                data-deck-leader-placeholder
                onClick={openLeaderPicker}
                className="flex aspect-[5/7] w-28 shrink-0 flex-col items-center justify-center rounded-[8px] border border-dashed border-error/50 bg-error/5 p-2 text-center text-label-sm text-error transition-colors hover:bg-error/10"
              >
                选择一位领袖
              </button>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <h2 className="font-display text-headline-md text-on-surface">尚未选择领袖</h2>
                <p className="text-body-sm text-on-surface-muted">点击左侧占位卡或从右侧牌池选择领袖开始构筑卡组。</p>
                <div>
                  <button type="button" onClick={openLeaderPicker} className={BTN_PRIMARY + " min-h-9 px-4"}>
                    选择领袖
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* (2) COST CURVE + TYPE & COLOR BREAKDOWN */}
        <section aria-label="构筑统计" className="flex flex-col gap-4 rounded-[12px] border border-outline bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 font-headline text-title-md text-on-surface">
              <BarChart3 size={18} className="text-on-surface-muted" aria-hidden="true" />
              费用曲线与构筑统计
            </h2>
            <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">总计 {total} 张</span>
          </div>

          <div className="rounded-[8px] border border-outline bg-surface-background p-3">
            <div className="grid h-28 grid-cols-8 items-end gap-2 pt-5">
              {bucketCounts.map((bucket) => {
                const isPeak = bucket.count > 0 && bucket.count === peakBucket;
                const barHeight = bucket.count > 0 ? Math.max(8, Math.round((bucket.count / peakBucket) * 72)) : 2;
                return (
                  <div key={bucket.label} className="flex h-full flex-col items-center justify-end gap-1">
                    <span className={`font-mono text-mono-sm tabular-nums ${isPeak ? "font-bold text-primary" : "text-on-surface-muted"}`}>
                      {bucket.count}
                    </span>
                    <div
                      className={`w-full rounded-[4px] transition-[height,background-color] duration-state-change ${isPeak ? "bg-primary" : bucket.count > 0 ? "bg-outline-strong" : "bg-outline"}`}
                      style={{ height: `${barHeight}px` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 grid grid-cols-8 gap-2 border-t border-outline pt-1 text-center font-mono text-mono-sm text-on-surface-muted">
              {bucketCounts.map((bucket) => {
                const isPeak = bucket.count > 0 && bucket.count === peakBucket;
                return (
                  <span key={bucket.label} className={isPeak ? "font-bold text-primary" : ""}>
                    {bucket.label}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-2">
              {([
                ["Character", "角色"],
                ["Event", "事件"],
                ["Stage", "舞台"],
              ] as const).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between rounded-[8px] border border-outline bg-surface-background px-3 py-2">
                  <span className="font-label text-label-sm text-on-surface-muted">{label}</span>
                  <span className="font-mono text-mono-md font-bold text-on-surface tabular-nums">{typeCounts[key]}</span>
                </div>
              ))}
            </div>

            {colorBreakdown.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-label-sm">
                  {colorBreakdown.map(([colorName, count]) => (
                    <span key={colorName} className="inline-flex items-center gap-1.5 font-label text-on-surface">
                      <span className={`size-2.5 rounded-full ${(COLOR_STYLES[colorName] ?? COLOR_STYLES["紫"]).bg}`} />
                      {colorName} <span className="font-mono font-bold text-primary tabular-nums">{count}</span>
                    </span>
                  ))}
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded-full border border-outline bg-surface-background">
                  {colorBreakdown.map(([colorName, count]) => (
                    <div
                      key={colorName}
                      className={`h-full ${(COLOR_STYLES[colorName] ?? COLOR_STYLES["紫"]).bg}`}
                      style={{ width: `${(count / Math.max(1, total)) * 100}%` }}
                      title={`${colorName} ${count}张`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* (3) GROUPED DECK LIST */}
        <section aria-label="卡组列表" data-deck-card-list className="flex flex-col gap-4 rounded-[12px] border border-outline bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between border-b border-outline pb-2.5">
            <h2 className="flex items-center gap-1.5 font-headline text-title-md text-on-surface">
              <List size={18} className="text-on-surface-muted" aria-hidden="true" />
              卡组列表
            </h2>
            <span className="font-mono text-mono-sm font-bold text-primary tabular-nums">{total} / {mainSize}</span>
          </div>

          <div data-deck-card-grid className="flex flex-col gap-3">
            {(["Character", "Event", "Stage"] as const).map((type) => {
              const group = entries.filter(e => e.card.type === type);
              if (!group.length) return null;
              const groupTotal = group.reduce((n, e) => n + e.count, 0);
              return (
                <div key={type} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between rounded-[6px] border border-outline bg-surface-background px-2.5 py-1">
                    <span className="font-label text-label-sm text-on-surface">{{ Character: "角色", Event: "事件", Stage: "舞台" }[type]}</span>
                    <span className="font-mono text-mono-sm font-bold text-primary tabular-nums">{groupTotal}</span>
                  </div>
                  <div className="divide-y divide-outline rounded-[8px] border border-outline bg-surface">
                    {group.map((entry) => {
                      const c = primaryDisplayColor(entry.card.color);
                      const colorClass = (COLOR_STYLES[c] ?? COLOR_STYLES["紫"]).bg;
                      const full = entry.count >= 4 && !UNLIMITED_COPY_CARDS.has(entry.card.number);
                      return (
                        <div
                          key={entry.card.number}
                          data-deck-card-grid-item
                          data-deck-card-number={entry.card.number}
                          data-deck-card-art
                          onPointerEnter={(e) => {
                            if (e.pointerType === "mouse") {
                              handleMouseEnter(entry.card, e.currentTarget.getBoundingClientRect(), entry.card.sprite ?? entry.card.image ?? CARD_BACK_SRC);
                            }
                          }}
                          onPointerLeave={() => handleMouseLeave()}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 transition-colors hover:bg-surface-background/60"
                        >
                          <button
                            type="button"
                            onClick={() => preview(entry.card)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <span className={`flex size-6 shrink-0 items-center justify-center rounded-[4px] font-mono text-mono-sm font-bold text-on-primary ${colorClass}`}>
                              {entry.card.cost}
                            </span>
                            <span className="truncate font-label text-label-md text-on-surface" title={entry.card.name}>{entry.card.name}</span>
                            <span className="shrink-0 font-mono text-mono-sm text-on-surface-muted">{entry.card.number}</span>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`减少一张 ${entry.card.name} ${entry.card.number}`}
                              onClick={() => removeCard(entry.card.number)}
                              className="flex size-7 items-center justify-center rounded-[6px] border border-outline bg-surface-background font-mono text-mono-sm text-on-surface transition-colors hover:bg-surface-subtle"
                            >
                              −
                            </button>
                            <span className="w-8 text-center font-mono text-mono-sm font-bold text-primary tabular-nums">×{entry.count}</span>
                            <button
                              type="button"
                              disabled={full}
                              aria-label={`增加一张 ${entry.card.name} ${entry.card.number}`}
                              onClick={() => addCard(entry.card)}
                              className="flex size-7 items-center justify-center rounded-[6px] border border-outline bg-surface-background font-mono text-mono-sm text-on-surface transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {!entries.length && (
              <p className="rounded-[8px] border border-dashed border-outline bg-surface-background/50 px-4 py-8 text-center text-body-sm text-on-surface-muted">
                暂无卡牌。点击右侧牌池中的「加入」即可添加。
              </p>
            )}
          </div>
        </section>
      </div>

      {/* 卡面异画（lg 档） */}
      <Modal
        open={tool === "art"}
        onClose={() => setTool(null)}
        eyebrow="DECK BUILDER · ALT ART"
        title="卡面异画"
        size="w780"
        mobileSheet
        footer={
          <>
            <button type="button" onClick={() => setTool(null)} className={BTN_SECONDARY + " px-6"}>
              取消
            </button>
            <button
              type="button"
              onClick={() => setTool(null)}
              title="卡面改动已实时写入卡组，点击关闭"
              className={BTN_PRIMARY + " px-5"}
            >
              应用
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-body-sm text-on-surface-muted">为卡组内每张卡选择展示用的异画版本，仅影响本地显示与预览图；选择后立即写入卡组。</p>
          <ArtworkPicker leader={leader} entries={entries} />
        </div>
      </Modal>

      {/* 构筑统计（xl 档） */}
      <Modal open={tool === "stats"} onClose={() => setTool(null)} eyebrow="DECK BUILDER · STATS" title="构筑统计" size="w900" mobileSheet>
        <div className="flex flex-col gap-6">
          <CostCurve entries={entries} />
          <DeckBreakdown entries={entries} />
          {leader && total > 0 && (
            <details className="rounded-[8px] border border-outline bg-surface-background p-3">
              <summary className="cursor-pointer text-label-md text-on-surface">同页试抽</summary>
              <div className="mt-3">
                <SimulatePanel key={entries.map((e) => e.card.number + ":" + e.count).join(",")} />
              </div>
            </details>
          )}
        </div>
      </Modal>

      {/* 分享卡组（md 档） */}
      <Modal
        open={tool === "share"}
        onClose={() => setTool(null)}
        eyebrow="DECK BUILDER · SHARE"
        title="分享卡组"
        size="w680"
        mobileSheet
        footer={
          <>
            <button type="button" onClick={() => setTool(null)} className={BTN_SECONDARY + " px-6"}>
              取消
            </button>
            <button
              type="button"
              disabled
              title="当前版本没有需要单独持久化的分享设置，分享链接由卡组实时生成；请用上方「复制链接」。"
              className={BTN_PRIMARY + " px-5"}
            >
              保存分享设置
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="deck-share-link" className="text-label-sm text-on-surface">卡组分享链接</label>
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <input
                id="deck-share-link"
                aria-label="卡组分享链接"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.target.select()}
                className={FIELD_UNDERLINE + " min-w-0 flex-1 font-mono text-mono-sm"}
              />
              <button
                type="button"
                className={BTN_SECONDARY + " shrink-0"}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                    setCopied(true);
                  } catch {
                    document.querySelector<HTMLInputElement>('[aria-label="卡组分享链接"]')?.select();
                  }
                }}
              >
                <Copy size={14} aria-hidden="true" />
                {copied ? "已复制" : "复制链接"}
              </button>
            </div>
          </div>
          <p className="text-label-sm text-on-surface-muted">任何人通过该链接即可导入同一套构筑。</p>
          <p className="text-label-sm text-on-surface-muted">
            分享链接由当前构筑实时生成，没有需要单独保存的分享设置，因此「保存分享设置」保持禁用。
          </p>
        </div>
      </Modal>

      {/* 导入/导出（lg 档）：合并原「新建/读取/清空/导入/导出」为一个工作区 */}
      <Modal
        open={tool === "io"}
        onClose={() => setTool(null)}
        eyebrow={EXPORT_TAB_META[exportTab].eyebrow}
        title="导入 / 导出卡组"
        size={EXPORT_TAB_META[exportTab].size}
        mobileSheet
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { handleNew(); setTool(null); }} className={BTN_SECONDARY}>新建卡组</button>
            <button type="button" onClick={() => setShowLoad(!showLoad)} aria-pressed={showLoad} className={BTN_SECONDARY}>读取已保存</button>
            <button type="button" onClick={() => { clearDeck(); setTool(null); }} className={BTN_SECONDARY}>清空当前</button>
            <button type="button" onClick={handleExport} className={BTN_SECONDARY}>导出卡组码</button>
            <button type="button" onClick={() => { setTool(null); setShowImport(true); }} className={BTN_SECONDARY}>导入卡组</button>
            {!valid && isValid() && <button type="button" onClick={handleSave} className={BTN_PRIMARY}>保存私人对战卡组</button>}
          </div>

          {/* 参考稿 35/36/39：导出按「文本代码 / 图片 / 打印」三标签切换 */}
          <section aria-label="导出方式" className="flex flex-col gap-4 border-t border-outline pt-4">
            <ExportTabs active={exportTab} onSelect={setExportTab} />
            {exportTab === "text" && (
              <div className="flex flex-col gap-2">
                <p className="text-body-sm text-on-surface-muted">复制卡组码即可在其他设备还原这份卡组。</p>
                <button type="button" onClick={handleExport} className={BTN_PRIMARY + " self-start"} disabled={!isValid()}>
                  复制卡组码
                </button>
              </div>
            )}
            {exportTab === "image" && (
              <div className="flex flex-col gap-2">
                <p className="text-body-sm text-on-surface-muted">生成一张包含领袖与卡组清单的分享图。图片在右侧工作区的「预览」中生成与下载。</p>
                <button type="button" onClick={() => setTool(null)} className={BTN_SECONDARY + " self-start"}>
                  回到工作区
                </button>
              </div>
            )}
            {exportTab === "print" && (
              <div className="flex flex-col gap-2">
                <p className="text-body-sm text-on-surface-muted">按 A4 或 Letter 排版代理卡，可直接打印。</p>
                <button
                  type="button"
                  onClick={() => { setTool(null); setPrintOpen(true); }}
                  className={BTN_PRIMARY + " self-start"}
                  disabled={!leader || total === 0 || total > mainSize}
                >
                  打开打印预览
                </button>
              </div>
            )}
          </section>

          {showLoad && (
            <section aria-label="已保存卡组" className="flex max-h-64 flex-col overflow-y-auto rounded-[8px] border border-outline">
              {Object.keys(savedDecks).length === 0 ? (
                <p className="py-6 text-center text-body-sm text-on-surface-muted">暂无保存的卡组</p>
              ) : (
                Object.entries(savedDecks).map(([name, savedDeck]) => (
                  <div key={name} className="flex items-center gap-3 border-b border-outline px-3 py-2 last:border-b-0">
                    <div className="relative w-8 shrink-0 overflow-hidden rounded-[4px] border border-outline" style={{ aspectRatio: "5 / 7" }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={thumbSrc(savedDeck.leaderSprite || CARD_BACK_SRC)}
                        alt={savedDeck.leaderName}
                        className="size-full object-cover"
                        onError={(e) => advanceImageFallback(e.currentTarget, [savedDeck.leaderSprite])}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-label-md text-on-surface">{name}</p>
                      <p className="truncate text-label-sm text-on-surface-muted">{savedDeck.leaderName || EMPTY}</p>
                      <div className="mt-0.5 flex gap-2 font-mono text-mono-sm text-on-surface-muted">
                        <span>角 {savedDeck.charCount}</span>
                        <span>事 {savedDeck.eventCount}</span>
                        <span>场 {savedDeck.stageCount}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col gap-1">
                      <button type="button" onClick={() => handleLoad(name)} className="rounded-[4px] border border-outline px-2 py-0.5 text-label-sm text-on-surface hover:bg-surface-subtle">载入</button>
                      <button type="button" onClick={() => setDeleteTarget(name)} className="rounded-[4px] border border-error/40 px-2 py-0.5 text-label-sm text-error hover:bg-error/5">删除</button>
                    </div>
                  </div>
                ))
              )}
            </section>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-label-sm text-on-surface">卡组码</span>
            <textarea
              readOnly
              value={exportText}
              onClick={(e) => (e.target as HTMLTextAreaElement).select()}
              placeholder="点击「导出卡组码」后显示"
              className="h-32 w-full resize-none rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 font-mono text-mono-sm text-on-surface outline-none transition-[border-color] duration-state-change focus:border-primary focus:ring-0"
            />
          </label>
          {exportText && (
            <div className="flex justify-end">
              <button type="button" onClick={handleCopy} className={BTN_SECONDARY}>{copied ? "✓ 已复制" : "复制到剪贴板"}</button>
            </div>
          )}
        </div>
      </Modal>

      {/* 导入卡组仍只接受粘贴卡组码，解析沿用 importDeckString。 */}
      <Modal
        open={showImport}
        onClose={() => { setShowImport(false); setImportText(""); setImportMsg(null); }}
        eyebrow="DECK IMPORT · PASTE"
        title="导入卡组"
        size="w740"
        mobileSheet
      >
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-label-sm text-on-surface">粘贴卡组码</span>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={"粘贴卡组码…\n支持两种格式:\n· 每行『数量 卡号』(本站导出格式)\n· 紧凑『数量x卡号』如 1xOP13-002 3xOP13-007 …(领航自动识别)"}
              className="h-32 w-full resize-none rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 font-mono text-mono-sm text-on-surface outline-none transition-[border-color] duration-state-change focus:border-primary focus:ring-0"
            />
          </label>
          {importMsg && <p className="text-label-sm text-success">{importMsg}</p>}
          <div className="flex justify-end gap-3 border-t border-outline pt-3">
            <button type="button" onClick={() => { setShowImport(false); setImportText(""); setImportMsg(null); }} className={BTN_SECONDARY}>取消</button>
            <button type="button" onClick={handleImportApply} disabled={!importText.trim()} className={BTN_PRIMARY}>导入</button>
          </div>
        </div>
      </Modal>

      {/* 卡组预览（xl 档）：保留原 <dialog> 截图/下载契约，仅换外观 */}
      {imagePreview && (
        <dialog
          ref={previewDialog}
          className={ui.previewDialog}
          aria-labelledby="deck-image-preview-title"
          data-portrait={imagePreview.portrait ? "" : undefined}
          data-testid="deck-image-preview"
          onClose={closeImagePreview}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
              event.currentTarget.close();
            }
          }}
        >
          <header className={ui.previewHeader}>
            <h2 id="deck-image-preview-title">卡组预览</h2>
            <button type="button" autoFocus aria-label="关闭一图流预览" onClick={() => previewDialog.current?.close()}><X size={20} /></button>
          </header>
          <div className={ui.previewStage} data-scroll={imagePreview.scroll ? "" : undefined}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imagePreview.url} width={imagePreview.width} height={imagePreview.height} alt={`${deckName.trim() || "未命名卡组"} · 卡组预览`} />
          </div>
          <footer className={ui.previewFooter}>
            <span>PNG · {imagePreview.width} × {imagePreview.height}</span>
            <button type="button" onClick={handleImageDownload} data-testid="deck-image-download"><Download size={16} />下载 PNG</button>
          </footer>
        </dialog>
      )}

      {/* 删除确认（sm 档） */}
      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="确认删除卡组？" size="sm" mobileSheet>
        <p className="truncate text-body-md text-on-surface">「{deleteTarget ?? EMPTY}」</p>
        <p className="mt-2 text-body-sm text-on-surface-muted">此操作不可撤销。</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setDeleteTarget(null)} className={BTN_SECONDARY + " min-h-11"}>取消</button>
          <button
            type="button"
            onClick={() => { if (deleteTarget) handleDelete(deleteTarget); setDeleteTarget(null); }}
            className="min-h-11 rounded-[6px] bg-error text-label-md text-on-primary transition-colors hover:brightness-110"
          >
            确认删除
          </button>
        </div>
      </Modal>

      {printOpen && leader && <ProxySheets leader={leader} entries={entries} language={language} onClose={() => setPrintOpen(false)}/>}
      {/* 更换领袖（xl 档 = 920px，对齐参考稿 31） */}
      <ChangeLeaderModal
        open={leaderPickerOpen}
        onClose={() => setLeaderPickerOpen(false)}
        onOpenPool={onPickLeader}
      />
      {/* 悬停大图预览 */}
      <AnimatePresence>
        {hover && <CardHoverPreview info={hover} />}
      </AnimatePresence>

      <CardInfoPanel card={modal} onClose={() => setModal(null)} compactMobile />
    </>
  );
}

// ── 费用曲线（炉石风格柱状图） ────────────────────────────────────────────────

const BAR_COLORS = [
  "bg-gradient-to-t from-emerald-600 to-emerald-400",   // 0
  "bg-gradient-to-t from-emerald-600 to-emerald-400",   // 1
  "bg-gradient-to-t from-teal-600 to-teal-400",          // 2
  "bg-gradient-to-t from-cyan-600 to-cyan-400",          // 3
  "bg-gradient-to-t from-blue-600 to-blue-400",          // 4
  "bg-gradient-to-t from-indigo-600 to-indigo-400",      // 5
  "bg-gradient-to-t from-violet-600 to-violet-400",      // 6
  "bg-gradient-to-t from-orange-600 to-orange-400",      // 7
  "bg-gradient-to-t from-red-600 to-red-400",            // 8
  "bg-gradient-to-t from-red-700 to-red-500",            // 9
];

function barColor(cost: number): string {
  return BAR_COLORS[Math.min(cost, BAR_COLORS.length - 1)] ?? BAR_COLORS[BAR_COLORS.length - 1];
}

function CostCurve({ entries }: { entries: DeckEntry[] }) {
  const costMap: Record<number, number> = {};
  entries.forEach((e) => {
    const c = Math.min(10, e.card.cost);
    costMap[c] = (costMap[c] ?? 0) + e.count;
  });

  const costs     = Object.keys(costMap).map(Number).sort((a, b) => a - b);
  const maxCost   = costs.length > 0 ? Math.max(10, costs[costs.length - 1]) : 10;
  const maxCount  = Math.max(1, ...Object.values(costMap));
  const allCosts  = Array.from({ length: maxCost + 1 }, (_, i) => i);

  // 无卡牌时占位
  if (costs.length === 0) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-label-sm text-on-surface-muted">费用曲线</span>
        <div className="flex h-12 items-center justify-center rounded-[8px] border border-outline bg-surface-subtle">
          <span className="text-label-sm text-on-surface-muted">暂无卡牌</span>
        </div>
      </div>
    );
  }

  const CHART_H = 64; // h-16 = 64px
  const LABEL_H = 16; // x轴标签高度
  const NUM_H   = 14; // 数量数字高度

  return (
    <div className="flex flex-col gap-2">
      <span className="text-label-sm text-on-surface-muted">费用曲线</span>
      <div className="flex h-16 gap-px rounded-[8px] border border-outline bg-surface-subtle/60 px-1.5">
        {allCosts.map((i) => {
          const count   = costMap[i] ?? 0;
          const ratio   = maxCount > 0 ? count / maxCount : 0;
          const barMax  = CHART_H - LABEL_H - (count > 0 ? NUM_H : 0);
          const barH    = count > 0 ? Math.max(4, Math.round(ratio * barMax)) : 0;
          return (
            <div key={i} className="flex-1 flex flex-col items-center" style={{ paddingTop: CHART_H - LABEL_H - barH - (count > 0 ? NUM_H : 0) }}>
              {/* 数量 */}
              <span className={`font-mono text-[9px] font-bold leading-none mb-0.5 tabular-nums ${
                count > 0 ? "text-on-surface" : "text-transparent"
              }`}>
                {count > 0 ? count : " "}
              </span>
              {/* 柱体 */}
              <div
                className={`w-full rounded-t transition-[height,background-color] duration-state-change ${
                  count > 0 ? barColor(i) : "bg-transparent"
                }`}
                style={{ height: barH, minHeight: count > 0 ? 4 : 0 }}
              />
              {/* X轴 */}
              <span className={`font-mono text-[9px] leading-none mt-0.5 tabular-nums ${
                count > 0 ? "text-on-surface-muted" : "text-on-surface-muted/40"
              }`}>
                {i === 10 ? "10+" : i}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── 卡组卡面网格项 ────────────────────────────────────────────────────────

function DeckCardGridItem({
  language, full, card,
  badge,
  badgeClassName,
  title,
  actionLabel,
  actionSymbol,
  onClick,
  onAction,
  onRemove,
  onMouseEnter,
  onMouseLeave,
  onLongPress,
}: {
  language: CardLanguage;
  full: boolean;
  card: CardData;
  badge: string;
  badgeClassName: string;
  title: string;
  actionLabel: string;
  actionSymbol: "+" | "✕";
  onClick: () => void;
  onAction: () => void;
  onRemove?: () => void;
  onMouseEnter: (card: CardData, rect: DOMRect, currentSprite: string) => void;
  onMouseLeave: () => void;
  onLongPress: (card: CardData) => void;
}) {
  const sprite = card.sprite ?? CARD_BACK_SRC;
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
    pressStart.current = null;
  }, []);

  useEffect(() => () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" || !e.isPrimary) return;

    clearLongPressTimer();
    suppressClickUntil.current = 0;
    pressStart.current = { x: e.clientX, y: e.clientY };
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null;
      suppressClickUntil.current = Date.now() + TOUCH_CLICK_SUPPRESS_DURATION;
      onLongPress(card);
    }, TOUCH_LONG_PRESS_DELAY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" || !pressStart.current) return;
    const deltaX = e.clientX - pressStart.current.x;
    const deltaY = e.clientY - pressStart.current.y;
    if (Math.hypot(deltaX, deltaY) > TOUCH_MOVE_TOLERANCE) clearLongPressTimer();
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (Date.now() < suppressClickUntil.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onClick();
  };

  return (
    <div
      className="group min-w-0"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          onMouseEnter(card, e.currentTarget.getBoundingClientRect(), sprite);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") onMouseLeave();
        else clearLongPressTimer();
      }}
      data-deck-card-grid-item
      data-deck-card-number={card.number}
    >
      <button
        type="button"
        data-deck-card-art
        className="relative block aspect-[5/7] w-full overflow-hidden rounded-[8px] border border-outline bg-surface-subtle shadow-sm outline-none transition-[transform,border-color,box-shadow] duration-card-lift hover:-translate-y-0.5 hover:border-primary hover:shadow-lg focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/60"
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={clearLongPressTimer}
        onPointerCancel={clearLongPressTimer}
        title={title}
        aria-label={`${card.name}，${badge}。${title}`}
      >
        <DeckArt card={card} language={language}/>
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/75 to-transparent" />
        <span
          className={`pointer-events-none absolute bottom-1 left-1/2 max-w-[calc(100%-0.35rem)] -translate-x-1/2 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[clamp(0.65rem,3vw,0.85rem)] font-black leading-none shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${badgeClassName}`}
          style={{ textShadow: "0 1px 2px rgba(0,0,0,0.95)" }}
        >
          {badge}
        </span>
      </button>

      <div className="mt-1 flex gap-1">
        {onRemove && <button type="button" aria-label={"减少一张 " + card.name + " " + card.number} title={"减少一张 " + card.name + " " + card.number} onClick={onRemove}
          className={ui.adjust}>−</button>}
        <button type="button" aria-label={actionLabel} title={actionLabel} disabled={full} onClick={onAction}
          className={ui.adjust}>{actionSymbol}</button>
      </div>
    </div>
  );
}
