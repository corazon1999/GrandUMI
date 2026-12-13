"use client";

import { useEffect, useState } from "react";
import { getSelectedDeckName, loadAllDecks, replaceAllDecks, subscribeDecksUpdated } from "@/data/DeckMapper";
import { NetManager } from "@/net/NetManager";
import { useNetStore } from "@/store/netStore";
import {
  DON_NAMES, SAMPLE_LINEUP, donBinding, donStorageKey,
  readPresets, setFace, updateBinding, type DonPreset,
} from "./donLineup";
import DonFace from "./DonFace";
import styles from "./Collect.module.css";

function backToCards() {
  const url = new URL(location.href);
  url.searchParams.delete("don");
  history.pushState(null, "", url);
}

export default function DonCollection() {
  const account = useNetStore(s => s.loggedIn ? s.account : "");
  return <Collection key={account} account={account} />;
}

function Collection({ account }: { account: string }) {
  const [decks, setDecks] = useState(loadAllDecks);
  const [deckName, setDeckName] = useState(() => getSelectedDeckName() ?? "");
  const deck = Object.hasOwn(decks, deckName) ? decks[deckName] : Object.values(decks)[0];
  const bound = donBinding(deck?.spriteMap);
  const [lineup, setLineup] = useState(bound || SAMPLE_LINEUP);
  const [slot, setSlot] = useState(0);
  const [name, setName] = useState("");
  const [presets, setPresets] = useState<DonPreset[]>([]);
  const [message, setMessage] = useState("");
  const [request, setRequest] = useState<{ deckName: string; lineup: string }>();
  const storageKey = donStorageKey(account);
  useEffect(() => {
    try { setPresets(readPresets(localStorage.getItem(storageKey))); }
    catch { setMessage("本机套装读取失败，请检查浏览器存储。"); }
    return subscribeDecksUpdated(() => setDecks(loadAllDecks()));
  }, [storageKey]);

  useEffect(() => {
    if (!request) return;
    if (decks[request.deckName] && donBinding(decks[request.deckName].spriteMap) === request.lineup) {
      setMessage(request.lineup ? "已绑定，下一局生效。" : "已解除绑定。");
      setRequest(undefined);
      return;
    }
    const timer = window.setTimeout(() => {
      setMessage("未收到卡组更新，请检查连接后重试。");
      setRequest(undefined);
    }, 10000);
    return () => clearTimeout(timer);
  }, [request, decks]);

  function savePresets(next: DonPreset[], success: string) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setPresets(next);
      setMessage(success);
    } catch { setMessage("无法保存，请检查浏览器存储空间。"); }
  }

  function save() {
    const title = name.trim();
    if (!title) return;
    const item = { name: title, lineup };
    const exists = presets.some(p => p.name === title);
    if (exists && !confirm("覆盖本机套装「" + title + "」？已绑定的卡组将保留原外观。")) return;
    savePresets([item, ...presets.filter(p => p.name !== title)], "已保存到本机。");
    setName(title);
  }

  function bind(next: string) {
    if (!deck || request) return;
    if (account) {
      const command = { proto: "MsgBindDonLineup", deckName: deck.name, lineup: next };
      if (!NetManager.send(command)) return setMessage("连接已断开，请稍后重试。");
      setRequest(command);
      setMessage("等待卡组同步…");
    } else {
      const current = loadAllDecks();
      if (!Object.hasOwn(current, deck.name)) return setMessage("卡组已变动，请重新选择。");
      const target = current[deck.name];
      try {
        replaceAllDecks(Object.values(current).map(d => d.name === deck.name
          ? { ...target, spriteMap: updateBinding(target.spriteMap, next) } : d));
        setMessage(next ? "已绑定到本机卡组。" : "已解除绑定。");
      } catch { setMessage("本机卡组保存失败，请检查浏览器存储。"); }
    }
  }

  return (
    <section className={styles.page} aria-label="DON!! 收藏">
      <div className={styles.container}>
        <header className={styles.header}>
          <div><small>GrandUMI　/　外观图鉴</small><h1>DON!! 收藏</h1></div>
          <button onClick={backToCards}>返回卡牌图鉴</button>
        </header>
        <div className={styles.donBody}>
          <div>
            <div className={styles.row}>
              <h2>第 {slot + 1} 张 · {DON_NAMES[Number(lineup[slot])]}</h2>
              <button onClick={() => setLineup(lineup[slot].repeat(10))}>全部用这款</button>
              <button onClick={() => setLineup(SAMPLE_LINEUP)}>每款一张</button>
            </div>
            <div className={styles.donGrid + " " + styles.slots}>
              {Array.from(lineup, (id, index) => (
                <button key={index} aria-pressed={slot === index}
                  aria-label={"位置 " + (index + 1) + " · " + DON_NAMES[Number(id)]}
                  onClick={() => setSlot(index)}>
                  <DonFace id={id} />
                  <span>{String(index + 1).padStart(2, "0")}</span>
                </button>
              ))}
            </div>
            <div className={styles.row}>
              <h2>咚卡图鉴</h2>
              <span>选好位置，再点选款式。选完自动前进一格。</span>
            </div>
            <div className={styles.donGrid}>
              {DON_NAMES.map((label, id) => (
                <button key={id} aria-pressed={lineup[slot] === String(id)} aria-label={label}
                  onClick={() => {
                    setLineup(setFace(lineup, slot, String(id)));
                    setSlot((slot + 1) % 10);
                    setMessage("");
                  }}>
                  <DonFace id={String(id)} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
          <aside className={styles.side}>
            <h2>绑定卡组</h2>
            {deck ? (
              <>
                <select aria-label="选择绑定卡组" value={deck.name} disabled={!!request}
                  onChange={e => { setDeckName(e.target.value); setMessage(""); }}>
                  {Object.values(decks).map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
                </select>
                <p>{account ? "绑定随账号同步，下一局生效。" : "游客绑定仅保存在本机。"}
                  修改本机套装后，重新绑定即可更新外观。</p>
                {deck.leader === "OP15-058" && <p>这名领航仅使用前六张咚卡。</p>}
                {bound ? <>
                  <div className={styles.mini} aria-label="当前绑定">
                    {Array.from(bound, (id, index) => <DonFace key={index} id={id} />)}
                  </div>
                  <div className={styles.row}>
                    <button onClick={() => { setLineup(bound); setName(""); setSlot(0); }}>载入当前绑定</button>
                    <button disabled={!!request} onClick={() => bind("")}>解除绑定</button>
                  </div>
                </> : <p>此卡组尚未绑定外观。</p>}
                <button className={styles.primary} disabled={!!request || bound === lineup} onClick={() => bind(lineup)}>
                  {bound === lineup ? "当前搭配已绑定" : "绑定这十张"}
                </button>
              </>
            ) : <p>先到组卡页保存一副卡组，就可以在这里绑定外观。</p>}
            <output role="status">{message}</output>
            <h2>本机套装</h2>
            <div className={styles.row}>
              <input aria-label="套装名称" value={name} maxLength={24} placeholder="输入套装名称"
                onChange={e => setName(e.target.value)} />
              <button disabled={!name.trim()} onClick={save}>保存套装</button>
            </div>
            {presets.map(item => (
              <div key={item.name} className={styles.preset}>
                <button aria-label={"载入套装 " + item.name}
                  onClick={() => { setName(item.name); setLineup(item.lineup); setSlot(0); setMessage(""); }}>
                  {item.name}
                  <span className={styles.mini}>
                    {Array.from(item.lineup, (id, index) => <DonFace key={index} id={id} />)}
                  </span>
                </button>
                <button aria-label={"删除套装 " + item.name} onClick={() => {
                  if (confirm("删除本机套装「" + item.name + "」？已绑定的卡组不受影响。"))
                    savePresets(presets.filter(p => p !== item), "已删除本机套装。");
                }}>删除</button>
              </div>
            ))}
          </aside>
        </div>
      </div>
    </section>
  );
}
