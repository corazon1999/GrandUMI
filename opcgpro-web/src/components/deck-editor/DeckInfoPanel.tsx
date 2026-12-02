"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { AnimatePresence } from "framer-motion";
import { useDeckStore, UNLIMITED_COPY_CARDS, type DeckEntry } from "@/store/deckStore";
import { useNetStore } from "@/store/netStore";
import { saveDeck, loadAllDecks, loadDeck, deleteDeck, nextDeckName, exportDeckString, importDeckString, getSelectedDeckName, setSelectedDeckName, subscribeDecksUpdated, type SavedDeck } from "@/data/DeckMapper";
import { HomeRequest } from "@/net/HomeProtocol";
import type { CardData } from "@/types/card";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";
import { downloadGeneratedDeckImage, generateDeckImage } from "@/lib/deckImageExport";
import CardHoverPreview, { type HoverInfo } from "./CardHoverPreview";
import SimulatePanel from "./SimulatePanel";
import { BarChart3, ChevronDown, Copy, Images, Printer, Share2, ShipWheel, ArrowDownUp } from "lucide-react";
import { ArtworkPicker, DeckArt, DeckBreakdown, ProxySheets } from "./DeckTools";
import { formatIssues, shareDeckUrl, type CardLanguage } from "./builderRules";
import ui from "./Builder.module.css";
import CardInfoPanel from "@/components/game/CardInfoPanel";

const HOVER_DELAY = 180;
const TOUCH_LONG_PRESS_DELAY = 500;
const TOUCH_MOVE_TOLERANCE = 10;
const TOUCH_CLICK_SUPPRESS_DURATION = 1000;

type SaveState = "idle" | "saved" | "error";
type ImageExportState = "idle" | "exporting" | "error";

interface DeckImagePreview {
  url: string;
  filename: string;
  width: number;
  height: number;
}

export default function DeckInfoPanel({ initialName, language, don, onDon, onPickLeader }: {
  initialName?: string; language: CardLanguage; don: number; onDon: (id: number) => void; onPickLeader: () => void;
}) {
  const [tool, setTool] = useState<"art" | "don" | "io" | "stats" | "share" | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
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
  const imagePreviewUrl             = useRef<string | null>(null);
  const noticeTimer                 = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hover, setHover]           = useState<HoverInfo | null>(null);
  const [modal, setModal]           = useState<CardData | null>(null);
  const hoverTimer                  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const total = totalCards();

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
      const generated = await generateDeckImage({ deckName, leader, entries });
      const url = URL.createObjectURL(generated.blob);
      if (imagePreviewUrl.current) URL.revokeObjectURL(imagePreviewUrl.current);
      imagePreviewUrl.current = url;
      setImagePreview({
        url,
        filename: generated.filename,
        width: generated.width,
        height: generated.height,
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
  const shareUrl = tool === "share" && leader ? shareDeckUrl(deckName, leader, entries, extended, don) : "";
  const toggle = (next: typeof tool) => {
    handleMouseLeave();
    setTool(tool === next ? null : next);
    setCopied(false);
    setShowLoad(false);
    setShowExport(false);
    setShowImport(false);
  };
  const preview = (card: CardData) => { handleMouseLeave(); setModal(card); };
  return (
    <div className={ui.deck}>
      <div data-deck-toolbar-actions className={ui.toolbar}>
        <input type="text" maxLength={80} aria-label="卡组名称" placeholder="未命名卡组" value={deckName} onChange={e => setDeckName(e.target.value)}/>
        <b aria-live="polite">{total}/{mainSize}</b>
        <span className={ui.status} data-valid={valid}>{valid ? (extended ? "✓ 扩展" : "✓ 标准") : "× 无效卡组"}</span>
        <button onClick={() => toggle("art")} aria-pressed={tool === "art"}><Images/>卡面异画</button>
        <button onClick={() => toggle("stats")} aria-pressed={tool === "stats"}><BarChart3/>构筑统计</button>
        <button onClick={() => toggle("io")} aria-expanded={tool === "io"}><ArrowDownUp/>导入/导出</button>
        <button onClick={() => toggle("share")} disabled={!leader || total === 0 || total > mainSize}><Share2/>分享</button>
        <button onClick={() => setPrintOpen(true)} disabled={!leader || total === 0 || total > mainSize}><Printer/>打印</button>
        <button className={ui.save} onClick={handleSave} disabled={!valid} title={loggedIn ? "保存到账号" : "保存到此浏览器"}>
          {saveState === "saved" ? "✓ 已保存" : saveState === "error" ? "保存失败" : "保存卡组"}
        </button>
      </div>
      {issues.length > 0 && <div className={ui.issues} role="status">{issues.map(issue => <span key={issue}>{issue}</span>)}</div>}
      {notice?.type === "info" && <p className={ui.note} role="status">{notice.message}</p>}
      <div className={ui.deckScroll} onScroll={handleMouseLeave}>
      {tool === "stats" && <section className={ui.toolPanel} aria-label="统计">
        <CostCurve entries={entries}/><DeckBreakdown entries={entries}/>
        {leader && total > 0 && <details><summary>同页试抽</summary><SimulatePanel key={entries.map(e => e.card.number + ":" + e.count).join(",")}/></details>}
      </section>}
      {(tool === "art" || tool === "don") && <ArtworkPicker leader={leader} entries={entries} don={don} onDon={onDon} onlyDon={tool === "don"}/>}
      {tool === "share" && <div className={ui.share}><label>卡组分享链接<input aria-label="卡组分享链接" readOnly value={shareUrl} onFocus={e => e.target.select()}/></label>
        <button onClick={async () => { try { await navigator.clipboard.writeText(shareUrl); setCopied(true); } catch { document.querySelector<HTMLInputElement>('[aria-label="卡组分享链接"]')?.select(); } }}><Copy size={14}/>{copied ? "已复制" : "复制链接"}</button>
      </div>}
      {tool === "io" && <div className={ui.io}>
        <button onClick={() => { handleNew(); setTool(null); }}>新建</button>
        <button onClick={() => { setShowLoad(!showLoad); setShowImport(false); setShowExport(false); }}>读取</button>
        <button onClick={() => { clearDeck(); setTool(null); }}>清空</button>
        <button onClick={() => { setShowImport(!showImport); setShowLoad(false); setShowExport(false); setImportMsg(null); }}>导入</button>
        <button onClick={handleExport}>导出</button>
        <button onClick={handleImageExport} disabled={!leader || entries.length === 0 || imageExportState === "exporting"}>
          {imageExportState === "exporting" ? "正在生成预览…" : imageExportState === "error" ? "生成失败，请重试" : "▦ 导出一图流"}
        </button>
        {!valid && isValid() && <button onClick={handleSave}>保存私人对战卡组</button>}
      </div>}

      {/* 读取卡组面板 */}
      {showLoad && (
        <div className="border-b border-gray-800 bg-gray-900 max-h-64 overflow-y-auto shrink-0">
          {Object.keys(savedDecks).length === 0 ? (
            <p className="text-gray-600 text-xs text-center py-4">暂无保存的卡组</p>
          ) : (
            Object.entries(savedDecks).map(([name, deck]) => (
              <div
                key={name}
                className="flex items-center gap-2 px-3 py-2 hover:bg-gray-800 border-b border-gray-800/50"
              >
                {/* 领航头像 */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumbSrc(deck.leaderSprite || CARD_BACK_SRC)}
                  alt={deck.leaderName}
                  className="w-8 h-11 object-cover rounded border border-gray-700 shrink-0"
                  onError={(e) => advanceImageFallback(e.currentTarget, [deck.leaderSprite])}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-white text-xs font-medium truncate">{name}</p>
                  <p className="text-gray-500 text-[10px] truncate">{deck.leaderName}</p>
                  <div className="flex gap-1.5 mt-0.5">
                    <span className="text-yellow-500 text-[9px]">角{deck.charCount}</span>
                    <span className="text-green-500 text-[9px]">事{deck.eventCount}</span>
                    <span className="text-purple-500 text-[9px]">场{deck.stageCount}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    onClick={() => handleLoad(name)}
                    className="text-blue-400 hover:text-blue-300 text-[10px] px-1.5 py-0.5 rounded hover:bg-gray-700 transition-colors"
                  >
                    载入
                  </button>
                  <button
                    onClick={() => setDeleteTarget(name)}
                    className="text-red-500 hover:text-red-400 text-[10px] px-1.5 py-0.5 rounded hover:bg-gray-700 transition-colors"
                  >
                    删除
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 导出卡组面板 */}
      {showExport && (
        <div className="border-b border-gray-800 bg-gray-900 p-3 shrink-0">
          <textarea
            readOnly
            value={exportText}
            onClick={(e) => (e.target as HTMLTextAreaElement).select()}
            className="w-full h-32 bg-gray-800 text-gray-200 text-[11px] rounded-lg p-2 outline-none border border-gray-700 resize-none font-mono"
          />
          <div className="flex gap-2 mt-2">
            <button
              onClick={handleCopy}
              className="flex-1 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-xs font-bold transition-colors"
            >
              {copied ? "✓ 已复制" : "复制到剪贴板"}
            </button>
            <button
              onClick={() => setShowExport(false)}
              className="px-3 py-1.5 rounded-lg bg-gray-800 text-gray-400 text-xs hover:bg-gray-700 transition-colors"
            >
              关闭
            </button>
          </div>
        </div>
      )}

      {/* 导入卡组面板 */}
      {showImport && (
        <div className="border-b border-gray-800 bg-gray-900 p-3 shrink-0">
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={"粘贴卡组码…\n支持两种格式:\n· 每行『数量 卡号』(本站导出格式)\n· 紧凑『数量x卡号』如 1xOP13-002 3xOP13-007 …(领航自动识别)"}
            className="w-full h-32 bg-gray-800 text-gray-200 text-[11px] rounded-lg p-2 outline-none border border-gray-700 focus:border-orange-500 resize-none font-mono"
          />
          {importMsg && <p className="text-emerald-400 text-[11px] mt-1.5">{importMsg}</p>}
          <div className="flex gap-2 mt-2">
            <button
              onClick={handleImportApply}
              disabled={!importText.trim()}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-colors ${importText.trim() ? "bg-orange-500 hover:bg-orange-400 text-white" : "bg-gray-800 text-gray-600 cursor-not-allowed"}`}
            >
              导入
            </button>
            <button
              onClick={() => { setShowImport(false); setImportText(""); setImportMsg(null); }}
              className="px-3 py-1.5 rounded-lg bg-gray-800 text-gray-400 text-xs hover:bg-gray-700 transition-colors"
            >
              关闭
            </button>
          </div>
        </div>
      )}

      {/* 一图流预览弹窗 */}
      {imagePreview && (
        <div
          className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/85 p-3 sm:p-6"
          onClick={closeImagePreview}
          data-testid="deck-image-preview-backdrop"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="deck-image-preview-title"
            className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-gray-700 bg-gray-950 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
            data-testid="deck-image-preview"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-800 px-4 py-3">
              <div className="min-w-0">
                <h2 id="deck-image-preview-title" className="truncate text-sm font-bold text-white">
                  一图流预览 · {deckName.trim() || "未命名卡组"}
                </h2>
                <p className="mt-0.5 text-[10px] text-gray-500">
                  {imagePreview.width} × {imagePreview.height} PNG
                </p>
              </div>
              <button
                onClick={closeImagePreview}
                aria-label="关闭一图流预览"
                className="mr-12 grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-gray-900 text-gray-400 transition-colors hover:bg-gray-800 hover:text-white sm:mr-0"
              >
                ✕
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden bg-black/40 p-3 sm:p-5">
              <div className="relative h-full w-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreview.url}
                  alt={`${deckName.trim() || "未命名卡组"} 一图流预览`}
                  className="absolute inset-0 m-auto block h-auto max-h-full w-auto max-w-full rounded-lg object-contain shadow-xl"
                />
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-gray-800 bg-gray-950 px-4 py-3">
              <p className="hidden text-[11px] text-gray-500 sm:block">预览不会自动下载，确认后可保存 PNG</p>
              <div className="ml-auto flex gap-2">
                <button
                  onClick={closeImagePreview}
                  className="min-h-11 rounded-lg bg-gray-800 px-4 py-2 text-xs text-gray-300 transition-colors hover:bg-gray-700"
                >
                  关闭
                </button>
                <button
                  onClick={handleImageDownload}
                  className="min-h-11 rounded-lg bg-orange-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-orange-400"
                  data-testid="deck-image-download"
                >
                  下载 PNG
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 删除确认弹窗 */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-5 w-72 shadow-2xl">
            <p className="text-white text-sm text-center mb-1">确认删除卡组？</p>
            <p className="text-gray-400 text-xs text-center mb-4 truncate">「{deleteTarget}」</p>
            <p className="text-gray-600 text-[10px] text-center mb-4">此操作不可撤销</p>
            <div className="flex gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2 rounded-lg bg-gray-800 text-gray-300 text-xs hover:bg-gray-700 transition-colors"
              >
                取消
              </button>
              <button
                onClick={() => { handleDelete(deleteTarget); setDeleteTarget(null); }}
                className="flex-1 py-2 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-500 transition-colors"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={ui.specialRow}>
        <section><h3>领袖</h3>
          {leader ? <div className={ui.leaderTile}>
            <button onClick={() => preview(leader)} title={leader.name}><DeckArt card={leader} language={language}/></button>
            <button aria-label="更换领袖" onClick={onPickLeader}><ChevronDown size={13}/></button>
          </div> : <button data-deck-leader-placeholder className={ui.emptyLeader} onClick={onPickLeader}>选择一位领袖。</button>}
        </section>
        <section><h3>DON!!</h3><button className={ui.don} onClick={() => toggle("don")} title="更换 DON!! 卡面">
          <img src={`/deck-builder/don-${don}.webp`} alt="DON!!"/><Copy size={15}/>
        </button></section>
      </div>
      <div data-deck-card-list className={ui.cardList}>
        {(["Character", "Event", "Stage"] as const).map(type => {
          const group = entries.filter(e => e.card.type === type);
          if (!group.length) return null;
          return <section key={type}><h3>{{ Character: "角色", Event: "事件", Stage: "场地" }[type]} · {group.reduce((n, e) => n + e.count, 0)}</h3>
            <div data-deck-card-grid className={ui.deckGrid}>{group.map(entry => <DeckCardGridItem
              key={entry.card.number} card={entry.card} language={language} badge={`× ${entry.count}`}
              badgeClassName="bg-slate-950/90 text-white" title="点击减少一张，长按查看详情"
              actionLabel={`增加一张 ${entry.card.name} ${entry.card.number}`} actionSymbol="+"
              full={entry.count >= 4 && !UNLIMITED_COPY_CARDS.has(entry.card.number)}
              onClick={() => removeCard(entry.card.number)} onAction={() => addCard(entry.card)} onRemove={() => removeCard(entry.card.number)}
              onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} onLongPress={preview}
            />)}</div>
          </section>;
        })}
        {!entries.length && <p className={ui.empty}>暂无卡牌。点击牌池中的卡牌即可添加。</p>}
      </div>
      <ShipWheel className={ui.watermark} strokeWidth={0.8} aria-hidden="true"/>
      </div>
      {printOpen && leader && <ProxySheets leader={leader} entries={entries} language={language} onClose={() => setPrintOpen(false)}/>}
      {/* 悬停大图预览 */}
      <AnimatePresence>
        {hover && <CardHoverPreview info={hover} />}
      </AnimatePresence>

      <CardInfoPanel card={modal} onClose={() => setModal(null)} compactMobile />

    </div>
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
      <div className="flex flex-col gap-1">
        <span className="text-gray-500 text-[10px]">费用曲线</span>
        <div className="flex items-center justify-center h-12 bg-gray-800/50 rounded-lg">
          <span className="text-gray-700 text-[10px]">暂无卡牌</span>
        </div>
      </div>
    );
  }

  const CHART_H = 64; // h-16 = 64px
  const LABEL_H = 16; // x轴标签高度
  const NUM_H   = 14; // 数量数字高度

  return (
    <div className="flex flex-col gap-2">
      <span className="text-gray-500 text-[10px]">费用曲线</span>
      <div className="flex gap-px h-16 bg-gray-800/30 rounded-lg px-1">
        {allCosts.map((i) => {
          const count   = costMap[i] ?? 0;
          const ratio   = maxCount > 0 ? count / maxCount : 0;
          const barMax  = CHART_H - LABEL_H - (count > 0 ? NUM_H : 0);
          const barH    = count > 0 ? Math.max(4, Math.round(ratio * barMax)) : 0;
          return (
            <div key={i} className="flex-1 flex flex-col items-center" style={{ paddingTop: CHART_H - LABEL_H - barH - (count > 0 ? NUM_H : 0) }}>
              {/* 数量 */}
              <span className={`text-[9px] font-bold leading-none mb-0.5 ${
                count > 0 ? "text-white/90" : "text-transparent"
              }`}>
                {count > 0 ? count : " "}
              </span>
              {/* 柱体 */}
              <div
                className={`w-full rounded-t transition-all ${
                  count > 0 ? barColor(i) : "bg-transparent"
                }`}
                style={{ height: barH, minHeight: count > 0 ? 4 : 0 }}
              />
              {/* X轴 */}
              <span className={`text-[9px] leading-none mt-0.5 ${
                count > 0 ? "text-gray-400" : "text-gray-700"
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
    >
      <button
        type="button"
        className="relative block aspect-[5/7] w-full overflow-hidden rounded-lg border border-gray-700 bg-gray-900 shadow-sm outline-none transition duration-150 hover:-translate-y-0.5 hover:border-gray-400 hover:shadow-lg focus-visible:border-orange-400 focus-visible:ring-2 focus-visible:ring-orange-400/70"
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
