"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { ArrowUpRight, BookOpen, Check, Layers3, Pencil, Plus, Trash2, Upload } from "lucide-react";
import styles from "./PlayerCollection.module.css";
import port from "./Campaign.module.css";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  loadAllDecks,
  deleteDeck,
  getSpriteMap,
  getSelectedDeckName,
  setSelectedDeckName,
  subscribeDecksUpdated,
  type SavedDeck,
} from "@/data/DeckMapper";
import { useNetStore } from "@/store/netStore";
import { HomeRequest } from "@/net/HomeProtocol";
import Link from "next/link";
import { builderHref } from "./homeLocation";
import Modal from "@/components/ui/Modal";
import { CARD_BACK_SRC } from "@/lib/sprite";
import CardArtImage from "@/components/ui/CardArtImage";
import DeckPlazaPanel from "./DeckPlazaPanel";
import VolumeCoverCarousel from "./VolumeCoverCarousel";

type DeckTab = "editor" | "mine" | "plaza";

export default function DeckChoosePanel({ children, onDeckSelected }: {
  children: ReactNode;
  onDeckSelected: () => void;
}) {
  const params = useSearchParams();
  const section = params.get("tab");
  const tab: DeckTab = section === "plaza" ? "plaza"
    : section === "mine" || params.get("view") === "deck" ? "mine" : "editor";
  const [keepEditor, setKeepEditor] = useState(tab === "editor");
  const [publishDeckName, setPublishDeckName] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "editor") setKeepEditor(true);
  }, [tab]);

  const setTab = (next: DeckTab) => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "builder");
    if (next === "editor") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
  };

  const openPublish = (name: string) => {
    setPublishDeckName(name);
    setTab("plaza");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <nav aria-label="构建卡组" className={styles.subnav}>
        {([["editor", "编辑卡组"], ["mine", "我的卡组"], ["plaza", "卡组广场"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-current={tab === id ? "page" : undefined}
            onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      {(tab === "editor" || keepEditor) && (
        <div hidden={tab !== "editor"} className="min-h-0 flex-1">{children}</div>
      )}
      {tab !== "editor" && <div className={"min-h-0 flex-1 " + port.sitePanel}>
        {tab === "mine" ? (
          <MyDeckPanel onDeckSelected={onDeckSelected} onPublishDeck={openPublish} onOpenDraft={() => setKeepEditor(false)} />
        ) : (
          <DeckPlazaPanel
            publishDeckName={publishDeckName}
            onPublishOpened={() => setPublishDeckName(null)}
            onGoMine={() => setTab("mine")}
          />
        )}
      </div>}
    </div>
  );
}

function MyDeckPanel({ onDeckSelected, onPublishDeck, onOpenDraft }: {
  onDeckSelected: () => void;
  onPublishDeck: (name: string) => void;
  onOpenDraft: () => void;
}) {
  useCardArtVersion();
  const [decks, setDecks] = useState<Record<string, SavedDeck>>({});
  const [selected, setSelected] = useState<string>("");
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const setGlobalDeck = useNetStore((s) => s.setSelectedDeck);

  /**
   * 将选中的卡组同步到全局 store
   * 直接从 SavedDeck（localStorage）构建卡组字符串，不依赖卡牌缓存
   * 避免启动时卡牌数据尚未加载导致同步失败
   */
  const syncToGlobal = (name: string) => {
    const allDecks = loadAllDecks();
    const saved = allDecks[name];
    if (!saved) return;
    // 直接从编号构建卡组字符串，无需查询 cardCache
    const cardsStr = [saved.leader, ...saved.cards].join("\n");
    setGlobalDeck({
      name,
      leader: saved.leader,
      leaderName: saved.leaderName,
      leaderSprite: saved.leaderSprite,
      cards: cardsStr,
    });

    // 将异画映射写入 sessionStorage，供对局初始化时还原
    const spriteMap = getSpriteMap(name);
    if (typeof window !== "undefined") {
      sessionStorage.setItem("grandumi_spriteMap", JSON.stringify(spriteMap));
    }
  };

  useEffect(() => {
    const refresh = () => setDecks(loadAllDecks());
    refresh();
    const saved = getSelectedDeckName();
    if (saved) {
      setSelected(saved);
      syncToGlobal(saved);
    }
    return subscribeDecksUpdated(refresh);
  }, []);

  const handleSelect = (name: string) => {
    setSelected(name);
    setSelectedDeckName(name);
    syncToGlobal(name);
    HomeRequest.selectDeck(name);
    // 选择卡组后自动返回大厅
    onDeckSelected();
  };

  const handleDeleteConfirm = () => {
    if (!deleteTarget) return;
    deleteDeck(deleteTarget);
    HomeRequest.deleteDeck(deleteTarget);
    if (selected === deleteTarget) {
      setSelected("");
      setSelectedDeckName(null);
      setGlobalDeck(null);
    }
    setDecks(loadAllDecks());
    setDeleteTarget(null);
  };

  const deckEntries = Object.entries(decks);

  return (
    <section aria-labelledby="deck-library-title" className={styles.scroller}>
      <div className={styles.page}>
        <header className={styles.deckCover}>
          <VolumeCoverCarousel placement="deck" />
          <div className={styles.coverContent}>
            <h1 id="deck-library-title">我的卡组</h1>
            <p><Layers3 size={16} aria-hidden="true" /> 已保存 {deckEntries.length} 副卡组</p>
            <div className={styles.coverActions}>
              <Link href={builderHref({ fresh: true })} onNavigate={onOpenDraft} className={styles.create}><Plus size={17} aria-hidden="true" />新建卡组</Link>
            </div>
          </div>
        </header>

        {deckEntries.length === 0 ? (
          <div className={styles.empty}>
            <BookOpen aria-hidden="true" size={32} />
            <h2>还没有卡组</h2>
            <p>新建卡组后，你可以在这里选用或发布它。</p>
          </div>
        ) : (
          <ul className={styles.deckGrid} aria-label="已保存的卡组">
            {deckEntries.map(([name, deck]) => (
              <li key={name} className={styles.deckCard} data-selected={selected === name}>
                <button type="button" className={styles.pick} onClick={() => handleSelect(name)} aria-label={`选用卡组 ${name} 并前往大厅`}>
                  <span className={styles.coverWell}>
                    <CardArtImage art={deck.leaderSprite || CARD_BACK_SRC} sizes="128px" alt="" />
                  </span>
                  <span className={styles.deckInfo}>
                    <span className={styles.number}>{deck.leader}</span>
                    <strong>{name}</strong>
                    <span className={styles.leaderName}>{deck.leaderName}</span>
                    <span className={styles.counts}>
                      <span><b>{deck.charCount}</b>角色</span>
                      <span><b>{deck.eventCount}</b>事件</span>
                      <span><b>{deck.stageCount}</b>场地</span>
                    </span>
                    <span className={styles.pickState}>{selected === name ? <><Check size={14} />已选择</> : <>选用卡组<ArrowUpRight size={14} /></>}</span>
                  </span>
                </button>
                <div className={styles.deckTools}>
                  <Link href={builderHref({ edit: name })} onNavigate={onOpenDraft} aria-label={`编辑卡组 ${name}`}>
                    <Pencil size={14} aria-hidden="true" />编辑
                  </Link>
                  <button type="button" onClick={() => onPublishDeck(name)}><Upload size={14} aria-hidden="true" />发布</button>
                  <button type="button" aria-label={`删除卡组 ${name}`} onClick={() => setDeleteTarget(name)}><Trash2 size={14} aria-hidden="true" />删除</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 删除确认弹窗 */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="确认删除卡组？"
        mobileSheet
        maxWidthClass="max-w-sm"
      >
        <p className="truncate text-sm text-gray-300">「{deleteTarget}」</p>
        <p className="mt-2 text-sm text-gray-500">删除后无法恢复。</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setDeleteTarget(null)} className="min-h-11 rounded-xl bg-gray-800 text-sm text-gray-300 hover:bg-gray-700">取消</button>
          <button type="button" onClick={handleDeleteConfirm} className="min-h-11 rounded-xl bg-red-600 text-sm font-bold text-white hover:bg-red-500">确认删除</button>
        </div>
      </Modal>
    </section>
  );
}
