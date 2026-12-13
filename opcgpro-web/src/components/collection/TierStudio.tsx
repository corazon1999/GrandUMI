"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import { getAllCachedCards, loadAllCards } from "@/data/CardLoader";
import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useNetStore } from "@/store/netStore";
import { thumbSrc } from "@/lib/sprite";
import type { CardData } from "@/types/card";
import Modal from "@/components/ui/Modal";
import { decodeList, encodeList, freshList, MAX_CARDS, MAX_ROWS, moveCard, moveRow,
  shareLink, TINTS, type TierList } from "./tierList";
import { downloadTierPoster } from "./tierPoster";
import styles from "./Collect.module.css";

const cardTypes = { Leader: "领航", Character: "角色", Event: "事件", Stage: "舞台" };

function navigate(tab: string) {
  const url = new URL(location.href);
  url.searchParams.set("tab", tab);
  url.searchParams.delete("sub");
  history.pushState(null, "", url);
}

export default function TierStudio({ shared }: { shared: string | null }) {
  const [cards, setCards] = useState<Map<string, CardData>>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const artVersion = useCardArtVersion();
  const account = useNetStore(s => s.loggedIn ? s.account.toLowerCase() : "");
  useEffect(() => {
    let active = true;
    setFailed(false);
    loadAllCards().then(() => {
      if (active) setCards(new Map(getAllCachedCards().map(c => [c.number, c])));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [retry, artVersion]);

  return (
    <section className={styles.page} aria-label="玩家自制强度榜">
      <div className={styles.container}>
        <header className={styles.header}>
          <div><small>GrandUMI　/　玩家创作</small><h1>自制强度榜</h1></div>
          <button onClick={() => navigate("ranking")}>返回数据统计</button>
        </header>
        {cards ? <Editor key={account} cards={cards} shared={shared}
          storageKey={"grandumi:tiers:v1:" + (account ? "account:" + account : "guest")} />
          : failed ? <button onClick={() => setRetry(n => n + 1)}>卡牌加载失败，重试</button> : "正在读取卡牌…"}
      </div>
    </section>
  );
}

function Editor({ cards, shared, storageKey }: {
  cards: Map<string, CardData>; shared: string | null; storageKey: string;
}) {
  const [initial] = useState(() => {
    if (shared !== null) return decodeList(shared, cards);
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? decodeList(saved, cards) : freshList();
    } catch { return freshList(); }
  });
  if (!initial) return (
    <div className={styles.row}>
      <p role="alert">{shared !== null ? "分享链接不完整或包含当前卡池没有的卡牌。" : "本机草稿无效，可能包含已移除的卡牌。"}</p>
      <button onClick={() => {
        if (shared !== null) navigate("tiers");
        else if (confirm("清除这份无效的本机草稿？")) { localStorage.removeItem(storageKey); location.reload(); }
      }}>{shared !== null ? "打开我的榜单" : "清除无效草稿"}</button>
    </div>
  );
  return <Board initial={initial} shared={shared !== null} cards={cards} storageKey={storageKey} />;
}

function Board({ initial, shared, cards, storageKey }: {
  initial: TierList; shared: boolean; cards: Map<string, CardData>; storageKey: string;
}) {
  const [list, setList] = useState(initial);
  const [readOnly, setReadOnly] = useState(shared);
  const [selected, select] = useState("");
  const [drag, setDrag] = useState("");
  const [hover, setHover] = useState<number>();
  const [search, setSearch] = useState("");
  const [type, setType] = useState("Leader");
  const [limit, setLimit] = useState(90);
  const [message, setMessage] = useState("");
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const qr = useRef<SVGSVGElement>(null);
  const used = new Set(list.rows.flatMap(r => r.cards));
  const keyword = search.trim().toLowerCase();
  const pool = Array.from(cards.values()).filter(card => !used.has(card.number)
    && (!type || type === card.type)
    && (card.number + card.name + card.color).toLowerCase().includes(keyword));
  const url = shareLink(location.href, list);
  const valid = list.title.trim() && list.rows.every(row => row.label.trim()) && used.size > 0;

  function edit(next: TierList) {
    setList(next);
    setMessage("");
    if (!shared) {
      try { localStorage.setItem(storageKey, encodeList(next)); }
      catch { setMessage("本机保存失败，请分享链接备份。"); }
    }
  }

  function keepCopy() {
    try {
      if (localStorage.getItem(storageKey) && !confirm("用当前副本覆盖本机已有的强度榜草稿？")) return;
      localStorage.setItem(storageKey, encodeList(list));
      navigate("tiers");
    } catch { setMessage("本机保存失败，请分享链接备份。"); }
  }

  function place(code: string, row: number, before?: string) {
    if (readOnly || !cards.has(code)) return;
    if (row !== -1 && !used.has(code) && used.size >= MAX_CARDS) {
      setMessage("一份榜单最多可加入 " + MAX_CARDS + " 张卡。");
      return;
    }
    edit(moveCard(list, code, row, before));
    select("");
  }

  function dropZone(row: number, before?: string) {
    return {
      onDragOver: (e: DragEvent) => {
        if (!drag) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setHover(row);
      },
      onDrop: (e: DragEvent) => {
        if (!drag) return;
        e.preventDefault();
        e.stopPropagation();
        place(drag, row, before);
        setDrag("");
        setHover(undefined);
      },
    };
  }

  function tile(code: string, row: number) {
    const card = cards.get(code)!;
    return (
      <button key={code} type="button" className={styles.tile} data-code={code}
        draggable={!readOnly} aria-pressed={selected === code} aria-label={card.name + " " + code}
        title={card.name + " · " + card.color + " · " + code}
        onDragStart={e => {
          e.dataTransfer.setData("text/plain", code);
          e.dataTransfer.effectAllowed = "move";
          setDrag(code);
        }}
        onDragEnd={() => { setDrag(""); setHover(undefined); }}
        onClick={e => {
          e.stopPropagation();
          if (!readOnly) select(selected === code ? "" : code);
        }}
        {...(row === -1 ? {} : dropZone(row, code))}>
        <span className={styles.art}>
          <span>{card.name}</span>
          <img src={thumbSrc(card.sprites[0] || card.sprite)} alt="" loading="lazy" draggable={false}
            onLoad={e => { e.currentTarget.hidden = false; }} onError={e => { e.currentTarget.hidden = true; }} />
        </span>
        {code}
      </button>
    );
  }

  async function exportImage() {
    if (!qr.current) return;
    setWorking(true);
    try {
      const missing = await downloadTierPoster(list, cards, qr.current);
      setMessage(missing ? String(missing) + " 张卡图暂不可用，图片中已保留卡名和卡号。" : "已生成带分享二维码的图片。");
    } catch { setMessage("图片生成失败，请重试或使用链接分享。"); }
    finally { setWorking(false); }
  }

  return (
    <>
      <div className={styles.row}>
        {readOnly ? <h2>{list.title}</h2>
          : <input aria-label="榜单标题" value={list.title} maxLength={32} placeholder="榜单标题"
            onChange={e => edit({ ...list, title: e.target.value })} />}
        <span>已排 {used.size} 张</span>
        {readOnly ? <button className={styles.primary} onClick={() => setReadOnly(false)}>复制再编辑</button>
          : <>
            {shared && <button onClick={keepCopy}>存为我的草稿</button>}
            <button disabled={list.rows.length === MAX_ROWS} onClick={() => edit({ ...list,
              rows: [...list.rows, { label: String(list.rows.length + 1), cards: [] }] })}>添加档位</button>
            <button onClick={() => { if (confirm("清空榜单并恢复默认档名？")) { edit(freshList()); select(""); } }}>重置</button>
          </>}
        <button disabled={!valid || working} onClick={exportImage}>{working ? "正在生成…" : "导出图片"}</button>
        <button className={styles.primary} disabled={!valid} onClick={() => { setCopied(false); setCopyFailed(false); setSharing(true); }}>链接与二维码</button>
      </div>
      <div hidden><QRCodeSVG value={url} ref={qr} marginSize={4} level="L" /></div>
      <div className={styles.notice}>
        <output role="status">{message || (readOnly ? "这是分享时的榜单。复制后可自由修改。" :
          shared ? "正在编辑副本。存为草稿或另行分享后再离开。" :
            "自动保存到本机。拖到档内或卡片前排序，也可先选卡再点档位。")}</output>
        {!readOnly && (!list.title.trim() || list.rows.some(r => !r.label.trim())) && <span>请补全标题和档名后再分享。</span>}
      </div>
      <div className={readOnly ? "" : styles.tierBody}>
        <div className={styles.board}>
          {list.rows.map((row, index) => (
            <div key={index} className={styles.tier} data-over={hover === index} {...dropZone(index)}>
              <div className={styles.rank} style={{ backgroundColor: TINTS[index % TINTS.length] }}>
                {readOnly ? <strong>{row.label}</strong> : <>
                  <input aria-label={"第 " + (index + 1) + " 档名称"} value={row.label} maxLength={10}
                    onChange={e => edit({ ...list, rows: list.rows.map((r, i) => i === index ? { ...r, label: e.target.value } : r) })} />
                  <div>
                    <button aria-label={"上移第 " + (index + 1) + " 档"} disabled={!index}
                      onClick={() => edit(moveRow(list, index, index - 1))}>↑</button>
                    <button aria-label={"下移第 " + (index + 1) + " 档"} disabled={index === list.rows.length - 1}
                      onClick={() => edit(moveRow(list, index, index + 1))}>↓</button>
                    <button aria-label={"删除第 " + (index + 1) + " 档"} disabled={list.rows.length === 1} onClick={() => {
                      if (!row.cards.length || confirm("删除此档并退回其中的卡牌？"))
                        edit({ ...list, rows: list.rows.filter((_, i) => i !== index) });
                    }}>×</button>
                  </div>
                </>}
              </div>
              <div className={styles.tray} onClick={() => selected && place(selected, index)}>
                {row.cards.map(code => tile(code, index))}
                {selected ? <button onClick={e => { e.stopPropagation(); place(selected, index); }}>放入此档</button>
                  : row.cards.length === 0 && <span>{readOnly ? "—" : "拖到这里"}</span>}
              </div>
            </div>
          ))}
        </div>
        {!readOnly && <aside className={styles.pool} data-over={hover === -1} {...dropZone(-1)}>
          <div className={styles.row}>
            <h2>候选卡 · {pool.length}</h2>
            <button disabled={!selected || !used.has(selected)} onClick={() => place(selected, -1)}>退回候选</button>
          </div>
          <div className={styles.row}>
            <select aria-label="候选类型" value={type} onChange={e => { setType(e.target.value); setLimit(90); }}>
              <option value="">全部</option>
              {Object.entries(cardTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <input type="search" placeholder="卡名、卡号或颜色" aria-label="搜索候选卡" value={search}
              onChange={e => { setSearch(e.target.value); setLimit(90); }} />
          </div>
          <div className={styles.candidates} key={keyword + type}>
            {pool.slice(0, limit).map(card => tile(card.number, -1))}
            {!pool.length && <p>暂无匹配卡牌。</p>}
            {pool.length > limit && <button onClick={() => setLimit(n => n + 90)}>显示更多</button>}
          </div>
        </aside>}
      </div>
      <Modal open={sharing} title="分享强度榜" onClose={() => setSharing(false)} size="sm">
        <div className={styles.share}>
          <QRCodeSVG value={url} size={380} marginSize={4} level="L" title="扫码查看这份榜单" />
          <p>扫码查看当前版本，复制后可以继续编辑。</p>
          <input readOnly value={url} aria-label="分享链接" onFocus={e => e.target.select()} />
          <button onClick={async () => {
            try { await navigator.clipboard.writeText(url); setCopied(true); setCopyFailed(false); }
            catch { setCopyFailed(true); }
          }}>{copied ? "已复制" : "复制链接"}</button>
          {copyFailed && <p role="status">请选中分享链接并手动复制。</p>}
        </div>
      </Modal>
    </>
  );
}
