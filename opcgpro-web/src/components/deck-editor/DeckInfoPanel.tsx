"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { memo, useState, useLayoutEffect, useEffect, useRef, useCallback, type ReactNode } from "react";
import { AnimatePresence } from "framer-motion";
import { useDeckStore, UNLIMITED_COPY_CARDS, type DeckEntry } from "@/store/deckStore";
import { useNetStore } from "@/store/netStore";
import { saveDeck, waitForDeckSave, loadAllDecks, loadDeck, deleteDeck, nextDeckName, exportDeckString, importDeckString, getSelectedDeckName, setSelectedDeckName, subscribeDecksUpdated, type SavedDeck } from "@/data/DeckMapper";
import { HomeRequest } from "@/net/HomeProtocol";
import type { CardData } from "@/types/card";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";
import { TYPE_NAMES } from "@/lib/advancedCardSearch";
import { summarize, bucketLabel, type StatKey, type Composition } from "./deckMetrics";
import { useDeckHistory } from "./useDeckHistory";
import DeckSummary, { CostCurve } from "./DeckSummary";
import type { Filters } from "./SearchPanel";
import VersionComparison from "./VersionComparison";
import work from "./Workbench.module.css";
import { DECK_IMAGE_PORTRAIT_COLUMNS, downloadGeneratedDeckImage, generateDeckImage } from "@/lib/deckImageExport";
import { MOBILE_VIEWPORT_QUERY } from "@/lib/layoutSettings";
import CardHoverPreview, { type HoverInfo } from "./CardHoverPreview";
import SimulatePanel from "./SimulatePanel";
import { ArrowDownUp, BarChart3, Columns2, Copy, Dice5, Download, Ellipsis, Eye, Images, List, Pencil, Printer, Redo2, Save, Share2, Undo2, X } from "lucide-react";
import { ArtworkPicker, DeckBreakdown, ExportTabs, ProxySheets, type ExportTab } from "./DeckTools";
import CardArtImage from "./CardArtImage";
import { playDeckFlightAnimation } from "./deckFlight";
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

type SaveState = "idle" | "saving" | "saved" | "error";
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
  deckName, setDeckName, recent, draftStatus, replaceDraft, onDiscard, onSaved,
  language,
  languageSlot,
  mobileHidden = false,
  onPickLeader, filters, onFilter, positions, remember,
}: {
  filters: Filters;
  onFilter: (key: StatKey, value: string) => void;
  positions: React.RefObject<{ deckTop: number }>;
  remember: (panel: "deck", position: number) => void;
  deckName: string;
  setDeckName: (name: string) => void;
  recent: string;
  draftStatus: string;
  replaceDraft: (action: string, imported?: boolean) => boolean;
  onDiscard: () => void;
  onSaved: (name: string) => boolean;
  language: CardLanguage;
  languageSlot?: ReactNode;
  mobileHidden?: boolean;
  onPickLeader: () => void;
}) {
  useCardArtVersion();
  const [tool, setTool] = useState<"art" | "io" | "stats" | "share" | "compare" | "simulate" | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [exportTab, setExportTab] = useState<ExportTab>("text");
  const [leaderPickerOpen, setLeaderPickerOpen] = useState(false);
  const extended = useDeckStore(state => state.filterShowSub1);
  const loggedIn = useNetStore((s) => s.loggedIn);
  const leader = useDeckStore((s) => s.leader);
  const entries = useDeckStore((s) => s.entries);
  const totalCards = useDeckStore((s) => s.totalCards);
  const isValid = useDeckStore((s) => s.isValid);
  const removeCard = useDeckStore((s) => s.removeCard);
  const addCard = useDeckStore((s) => s.addCard);
  const clearDeck = useDeckStore((s) => s.clearDeck);
  const setLeader = useDeckStore((s) => s.setLeader);
  const getMainSize = useDeckStore((s) => s.getMainSize);
  const notice = useDeckStore((s) => s.notice);
  const clearNotice = useDeckStore((s) => s.clearNotice);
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
  const editor = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const history = useDeckHistory(editor);
  const [pinned, setPinned] = useState<Composition | null>(null);
  const [compact, setCompact] = useState(true);
  const [sort, setSort] = useState("类型");
  const stats = summarize(entries);
  useLayoutEffect(() => {
    if (scroll.current?.clientHeight) scroll.current.scrollTop = positions.current.deckTop;
  }, [positions]);
  useEffect(() => {
    function close(event: Event) {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false;
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    };
  }, []);

  function resetSession() {
    setPinned(null);
    history.reset();
    scroll.current?.scrollTo(0, 0);
  }

  // 监听卡池点击派发的飞入动画：将左栏卡面平滑飞入右侧卡组网格对应卡位。
  useEffect(() => {
    const onFly = (event: Event) => {
      const detail = (event as CustomEvent<{ number: string; src: string; fromRect: DOMRect; isLeader?: boolean }>).detail;
      playDeckFlightAnimation(detail);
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

  useEffect(() => {
    setSaveState(s => s === "saved" || s === "error" ? "idle" : s);
  }, [entries, leader, extended]);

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
    if (!replaceDraft("新建卡组")) return;
    clearDeck();
    clearNotice();
    setDeckName(nextDeckName());
    resetSession();
    setShowLoad(false);
    setTool(null);
  };

  const doSave = async (name: string) => {
    try {
      const cards = entries.flatMap((e) => Array(e.count).fill(e.card) as CardData[]);
      const saved = saveDeck(name, leader!, cards, !loggedIn);
      if (loggedIn) {
        setSaveState("saving");
        if (!HomeRequest.saveDeck(saved) || !await waitForDeckSave(saved)) throw new Error("未收到账号卡组保存确认");
      } else {
        setSelectedDeckName(name);
      }
      setSavedDecks(loadAllDecks());
      setSaveState(onSaved(name) ? "saved" : "idle");
    } catch {
      setSaveState("error");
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
    if (!result || !replaceDraft("读取其他卡组")) return;
    clearDeck();
    setLeader(result.leader);
    // 把卡组里的卡片逐张加入 store
    const { addCard } = useDeckStore.getState();
    result.cards.forEach((c) => addCard(c));
    resetSession();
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
    if (!replaceDraft("导入卡组", true)) return;
    clearDeck();
    if (lead) setLeader(lead);
    const { addCard: add } = useDeckStore.getState();
    cards.forEach((c) => add(c));
    const added = useDeckStore.getState().totalCards();
    const omitted = skipped + cards.length - added;
    setImportMsg("已导入 " + added + " 张主卡" + (omitted ? "，跳过 " + omitted + " 张无效或不兼容的卡牌" : ""));
    setTimeout(() => { setShowImport(false); setImportText(""); setImportMsg(null); }, 1800);
  };

  const handleMouseEnter = useCallback((card: CardData, rect: DOMRect, currentSprite: string, placeholderSrc?: string) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHover({ card, rect, currentSprite, placeholderSrc }), HOVER_DELAY);
  }, []);

  const handleMouseLeave = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setHover(null);
  }, []);

  const mainSize = getMainSize();
  const issues = formatIssues(leader, entries, extended);
  for (const { card, count } of entries) {
    if (count > 4 && !UNLIMITED_COPY_CARDS.has(card.number))
      issues.push({ message: `${card.name} 最多投入 4 张`, cards: [card.number] });
  }
  const validate = useDeckStore(s => s.validate);
  const validation = validate();
  if (leader && total === mainSize && !validation.ok && validation.reason && !issues.length) {
    const reason = validation.reason;
    issues.push({ message: reason, cards: [leader, ...entries.map(e => e.card)].filter(c => reason.includes(c.number)).map(c => c.number) });
  }
  const valid = validation.ok && !issues.length;
  const flagged = new Set(issues.flatMap(issue => issue.cards));
  const status = !leader ? "请选择领袖" : total < mainSize ? `还差 ${mainSize - total} 张` :
    total > mainSize ? `多出 ${total - mainSize} 张` : valid ? "可对战" : validation.ok ? "仅限私人对战" : "请检查卡组";
  function locate(number: string) {
    const art = scroll.current?.querySelector<HTMLButtonElement>(`[data-deck-card-number="${CSS.escape(number)}"] button`);
    art?.scrollIntoView({ block: "nearest" });
    art?.focus({ preventScroll: true });
  }
  const ordered = [...entries];
  if (sort === "费用") ordered.sort((a, b) => a.card.cost - b.card.cost);
  if (sort === "加入顺序") ordered.sort((a,b) => history.order.indexOf(a.card.number) - history.order.indexOf(b.card.number));
  function heading(index: number) {
    const { card } = ordered[index];
    const previous = ordered[index - 1]?.card;
    if (sort === "加入顺序") return index ? "" : "主卡 · " + total;
    if (sort === "费用") {
      const cost = Math.min(10, card.cost);
      return previous && Math.min(10, previous.cost) === cost ? "" : `${bucketLabel(cost)}费 · ${stats.curve[cost]}`;
    }
    const type = TYPE_NAMES[card.type];
    return previous?.type === card.type ? "" : `${type === "场地" ? "舞台" : type} · ${stats.groups.类型.get(type)}`;
  }
  const shareUrl = tool === "share" && leader ? shareDeckUrl(deckName, leader, entries, extended) : "";
  const toggle = (next: typeof tool) => {
    handleMouseLeave();
    if (menu.current) menu.current.open = false;
    setTool(tool === next ? null : next);
    setCopied(false);
    setShowLoad(false);
    setShowExport(false);
    setShowImport(false);
  };
  const preview = useCallback((card: CardData) => { handleMouseLeave(); setModal(card); }, [handleMouseLeave]);
  const openLeaderPicker = () => { handleMouseLeave(); setLeaderPickerOpen(true); };
  return (
    <>
      <div data-deck-editor-panel aria-label="卡组" ref={editor} className={work.editor} data-mobile={!mobileHidden}>
        <section aria-label="卡组状态与操作栏" data-deck-toolbar-actions className={work.top}>
          <div className={work.nameBlock}>
            <div className={work.titleRow}>
              <label>
                <input aria-label="卡组名称" type="text" maxLength={80} placeholder="未命名卡组"
                  value={deckName} size={Math.max(5, deckName.length)}
                  onChange={e => {
                    setDeckName(e.target.value);
                    setSaveState(s => s === "saving" ? s : "idle");
                  }}/>
                <Pencil size={15}/>
              </label>
              <b aria-live="polite">{total}/{mainSize}</b>
              <span role="status" data-valid={valid} data-error={total > mainSize || !!issues.length}>{status}</span>
            </div>
            <small>{draftStatus === "restored" ? "已恢复草稿" : draftStatus === "saved" ? "✓ 本机已暂存" :
              draftStatus === "volatile" ? "未暂存" : saveState === "saved" ? "✓ 已保存" : leader ? leader.name + " · " + leader.number : "新建卡组"}</small>
          </div>
          <div data-deck-actions className={work.actions}>
            <button type="button" onClick={() => toggle("io")}><ArrowDownUp/>导入/导出</button>
            <button type="button" onClick={() => toggle("share")} disabled={!leader || !total || total > mainSize}><Share2/>分享</button>
            <button type="button" onClick={handleImageExport} ref={previewButton} aria-haspopup="dialog"
              disabled={!leader || !total || imageExportState === "exporting"}>
              <Eye/>{imageExportState === "exporting" ? "生成中…" : imageExportState === "error" ? "生成失败" : "预览"}
            </button>
            <details ref={menu} className={work.more}>
              <summary><Ellipsis/>更多</summary>
              <div>
                <button type="button" onClick={() => toggle("stats")}><BarChart3/>构筑统计</button>
                <button type="button" onClick={() => toggle("art")}><Images/>卡面异画</button>
                <button type="button" onClick={() => { menu.current!.open = false; openLeaderPicker(); }}><Pencil/>更换领袖</button>
                <button type="button" onClick={() => { menu.current!.open = false; setPrintOpen(true); }}
                  disabled={!leader || !total || total > mainSize}><Printer/>打印</button>
                {languageSlot}
              </div>
            </details>
            <button type="button" onClick={handleSave} disabled={!valid || saveState === "saving"}
              className={work.save} title={valid ? loggedIn ? "保存到账号" : "保存到此浏览器" : status}>
              <Save/>{saveState === "saving" ? "保存中…" : saveState === "saved" ? "已保存" : saveState === "error" ? "重试保存" : "保存卡组"}
            </button>
          </div>
        </section>

        {saveState === "error" && <p role="alert" className="text-label-sm text-error">暂未确认保存成功，草稿仍保留，请稍后重试。</p>}
        {issues.length > 0 && <div role="status" className={work.issues}>
          {issues.map(({ message, cards }) => cards.length ?
            <button type="button" key={message} title="定位卡牌" onClick={() => locate(cards[0])}>{message}</button>
            : <span key={message}>{message}</span>)}
          {validation.ok && <button type="button" disabled={saveState === "saving"} onClick={handleSave}>保存私人对战卡组</button>}
        </div>}
        {notice?.type === "info" && <p role="status" className="py-1 text-label-sm text-primary">{notice.message}</p>}

        <DeckSummary stats={stats} filters={filters} onFilter={leader ? onFilter : openLeaderPicker} details={() => toggle("stats")}/>
        <section aria-label="卡组列表" data-deck-card-list className={work.list}>
          <div className={work.listBar}>
            <h2>卡组列表</h2>
            <button type="button" aria-label="撤销" title="撤销 (Ctrl+Z)" disabled={!history.buttons.undo} onClick={() => history.move(false)}><Undo2/></button>
            <button type="button" aria-label="重做" title="重做 (Ctrl+Y)" disabled={!history.buttons.redo} onClick={() => history.move(true)}><Redo2/></button>
            <div className={work.actions}>
              <select value={sort} aria-label="卡组排序" onChange={e => setSort(e.target.value)}>
                <option value="类型">按类型</option><option value="费用">按费用</option><option value="加入顺序">按加入顺序</option>
              </select>
              <button type="button" aria-pressed={compact} onClick={() => setCompact(!compact)} title="切换卡号显示"><List/>紧凑</button>
              <button type="button" onClick={() => toggle("compare")}><Columns2/>版本对比</button>
              <button type="button" className={work.simulate} onClick={() => toggle("simulate")} disabled={!leader || !total}><Dice5/>试抽</button>
            </div>
          </div>
          <div className={work.scroll} data-deck-scroll ref={scroll} data-compact={compact} onScroll={e => {
            handleMouseLeave();
            if (e.currentTarget.clientHeight && e.currentTarget.scrollHeight > e.currentTarget.clientHeight)
              remember("deck", e.currentTarget.scrollTop);
          }}>
            <div data-deck-card-grid className={ui.deckGrid}>
              <div className={work.leader} data-deck-leader-slot data-deck-card-number={leader?.number}
                data-flagged={!!leader && flagged.has(leader.number)}>
                <h3>领袖</h3>
                {leader ? <>
                  <button type="button" data-deck-leader-art aria-label={"查看领袖 " + leader.name} onClick={() => preview(leader)}>
                    <CardArtImage card={leader} language={language} width={128} className="size-full object-contain"/>
                  </button>
                  <button type="button" onClick={openLeaderPicker}>更换领袖</button>
                </> : <button type="button" data-deck-leader-placeholder onClick={openLeaderPicker}>选择领袖</button>}
              </div>
              {ordered.map(({ card, count }, index) => (
                <DeckCardGridItem
                  key={card.number}
                  heading={heading(index)}
                  flagged={flagged.has(card.number)}
                  recent={recent === card.number}
                  card={card}
                  count={count}
                  language={language}
                  onPreview={preview}
                  onAdd={addCard}
                  onRemove={removeCard}
                  onMouseEnter={handleMouseEnter}
                  onMouseLeave={handleMouseLeave}
                />
              ))}
              {!entries.length && <p className={work.empty}>{leader ? "点击卡牌池中的卡牌加入卡组。" : "先选择领袖，再为这副卡组挑选卡牌。"}</p>}
            </div>
          </div>
        </section>
      </div>

      {tool === "compare" && <VersionComparison name={deckName} saved={savedDecks} initial={history.start}
        current={{leader, entries}} pinned={pinned} pin={setPinned} close={() => setTool(null)}/>}
      <Modal open={tool === "simulate"} onClose={() => setTool(null)} title="试抽" size="w900" mobileSheet>
        <SimulatePanel/>
      </Modal>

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
          <CostCurve stats={stats} />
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
            <button type="button" onClick={handleNew} className={BTN_SECONDARY}>新建卡组</button>
            <button type="button" onClick={() => setShowLoad(!showLoad)} aria-pressed={showLoad} className={BTN_SECONDARY}>读取已保存</button>
            <button type="button" onClick={() => {
              if (!replaceDraft("清空当前卡组")) return;
              clearDeck();
              setTool(null);
            }} className={BTN_SECONDARY}>清空当前</button>
            {draftStatus !== "clean" && <button type="button" onClick={() => {
              if (replaceDraft("重新载入")) onDiscard();
            }} className={BTN_SECONDARY}>丢弃草稿</button>}
            <button type="button" onClick={handleExport} className={BTN_SECONDARY}>导出卡组码</button>
            <button type="button" onClick={() => { setTool(null); setShowImport(true); }} className={BTN_SECONDARY}>导入卡组</button>
            {!valid && isValid() && <button type="button" onClick={handleSave} disabled={saveState === "saving"} className={BTN_PRIMARY}>保存私人对战卡组</button>}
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

// ── 卡组卡面网格项 ────────────────────────────────────────────────────────

const DeckCardGridItem = memo(function DeckCardGridItem({
  language, card, count, recent, heading, flagged,
  onPreview,
  onAdd,
  onRemove,
  onMouseEnter,
  onMouseLeave,
}: {
  language: CardLanguage;
  card: CardData;
  count: number;
  heading: string;
  flagged: boolean;
  recent: boolean;
  onPreview: (card: CardData) => void;
  onAdd: (card: CardData) => void;
  onRemove: (number: string) => void;
  onMouseEnter: (card: CardData, rect: DOMRect, currentSprite: string, placeholderSrc?: string) => void;
  onMouseLeave: () => void;
}) {
  const sprite = card.sprite ?? card.image ?? CARD_BACK_SRC;
  const full = count >= 4 && !UNLIMITED_COPY_CARDS.has(card.number);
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
      onPreview(card);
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
    onPreview(card);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onPreview(card);
  };

  return (
    <div
      className={ui.deckTile}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          onMouseEnter(card, e.currentTarget.getBoundingClientRect(), sprite, e.currentTarget.querySelector("img")?.currentSrc || undefined);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") onMouseLeave();
        else clearLongPressTimer();
      }}
      data-recent={recent || undefined}
      data-deck-card-grid-item
      data-deck-card-number={card.number}
      data-flagged={flagged}
    >
      {heading && <h3>{heading}</h3>}
      <div className={work.stack}>
        {Array.from({ length: Math.min(3, count - 1) }, (_, i) =>
          <i aria-hidden="true" key={i} style={{ transform: `translate(${(i+1)*3}px, ${(i+1)*3}px)` }}/>)}
        <button
          type="button"
          data-deck-card-art
          className="relative block aspect-[5/7] w-full overflow-hidden rounded-[8px] border border-outline bg-surface-subtle shadow-sm outline-none transition-[transform,border-color,box-shadow] duration-card-lift hover:-translate-y-0.5 hover:border-primary hover:shadow-lg focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/60"
          onClick={handleClick}
          onContextMenu={handleContextMenu}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={clearLongPressTimer}
          onPointerCancel={clearLongPressTimer}
          title={card.name}
          aria-label={`查看 ${card.name} ${card.number}，共 ${count} 张`}
        >
          {recent && <span className={ui.recent}>刚加入</span>}
          <CardArtImage card={card} art={sprite} language={language} width={128} className="size-full object-contain" />
        </button>
        <span className={work.quantity}>×{count}</span>
        <div className={work.quick} onPointerEnter={onMouseLeave} onFocus={onMouseLeave}>
          {[1,2,3,4].map(n => <button type="button" key={n} aria-pressed={count === n}
            aria-label={`将 ${card.name} ${card.number} 设为 ${n} 张`}
            onClick={() => useDeckStore.getState().setCardCount(card.number, n)}>{n}</button>)}
        </div>
      </div>
      <div className={work.caption}>
        <span className="w-full truncate text-left text-body-sm text-on-surface @[768px]:hidden" title={card.name}>{card.name}</span>
        <span className="text-[14px] text-on-surface">{card.number}</span>
        <span className="rounded-md bg-blue-50 px-1.5 text-[12px] text-tcg-blue">×{count}</span>
      </div>
      <div className={ui.deckAdjustments} onPointerEnter={onMouseLeave}>
        <button type="button" aria-label={`减少一张 ${card.name} ${card.number}`} onClick={() => onRemove(card.number)} className={ui.adjust}>−</button>
        <button type="button" aria-label={`增加一张 ${card.name} ${card.number}`} onClick={() => onAdd(card)} disabled={full} className={ui.adjust}>+</button>
      </div>
    </div>
  );
});
