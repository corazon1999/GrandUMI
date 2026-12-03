import { useState } from "react";
import { getCard } from "@/data/CardLoader";
import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { advanceImageFallback, catalogImageSrcSet, displaySrc, thumbSrc } from "@/lib/sprite";
import { matchesCode, nameOf, pct, ratio, type Decks, type Pair } from "@/lib/metaStats";
import { Select } from "./MetaStatsParts";
import styles from "./MetaStats.module.css";

export function StatCardArt({ code, portrait = false }: { code: string; portrait?: boolean }) {
  useCardArtVersion();
  const card = getCard(code);
  const source = card?.sprite || card?.sprites?.[0] || card?.image;
  return <img className={styles.cardArt} alt="" loading={portrait ? "eager" : "lazy"}
    src={portrait ? displaySrc(source) : thumbSrc(source)} srcSet={source ? catalogImageSrcSet(source) : undefined}
    sizes={portrait ? "(max-width: 760px) 25vw, 208px" : "(max-width: 760px) 33vw, 158px"}
    onError={({ currentTarget }) => {
      currentTarget.removeAttribute("srcset");
      advanceImageFallback(currentTarget, [displaySrc(source), thumbSrc(source), source, card?.image]);
    }} />;
}

const groupNames = { all: "全部", up: "优势", even: "均势", down: "劣势", mirror: "镜像", low: "低样本" };
type Group = keyof typeof groupNames;

function groupOf(rate: number | null, games: number): Group {
  if (games < 20 || rate == null) return "low";
  if (rate > 0.52) return "up";
  if (rate < 0.48) return "down";
  return "even";
}

function TurnOrderRate({ first, pair }: { first?: boolean; pair: Pair }) {
  const rate = first ? pair.firstRate : pair.secondRate;
  const games = first ? pair.firstGames : pair.secondGames;
  return <span data-result={groupOf(rate, games)} title={games.toLocaleString() + " 场"}>
    {first ? "先手" : "后手"}<b>{pct(rate)}</b>
  </span>;
}

export function MatchupGallery({ pairs, select }: { pairs: Pair[]; select: (code: string) => void }) {
  const [keyword, setKeyword] = useState("");
  const [group, setGroup] = useState<Group>("all");
  const [side, setSide] = useState("all");
  const [expanded, setExpanded] = useState(false);
  const rows = pairs.filter(p => matchesCode(p.code, keyword)).map(pair => {
    const rate = side === "first" ? pair.firstRate : side === "second" ? pair.secondRate : pair.rate;
    const games = side === "first" ? pair.firstGames : side === "second" ? pair.secondGames : pair.games;
    const bucket = pair.mirror ? "mirror" : groupOf(rate, games);
    return { pair, rate, games, bucket };
  }).filter(r => r.games > 0).sort((a, b) => Number(b.pair.mirror) - Number(a.pair.mirror)
    || b.games - a.games || a.pair.code.localeCompare(b.pair.code));
  const counts = { all: rows.length, up: 0, down: 0, even: 0, mirror: 0, low: 0 };
  for (const row of rows) counts[row.bucket]++;
  const filtered = rows.filter(row => group === "all" || row.bucket === group);
  const limit = filtered.some(row => row.pair.mirror) ? 21 : 20;
  const shown = expanded ? filtered : filtered.slice(0, limit);
  return <section aria-label="对阵分析" className={styles.gallerySection}>
    <h3>对阵分析</h3>
    <div className={styles.matchupTools}>
    <div className={styles.galleryFilters}>
      <input aria-label="搜索对手" placeholder="搜索对手名称或卡号" value={keyword}
        onChange={e => { setKeyword(e.target.value); setExpanded(false); }} />
      <Select label="对局顺序" value={side} options={{ all: "全部顺序", first: "我方先手", second: "我方后手" }}
        change={value => { setSide(value); setExpanded(false); }} />
    </div>
    <div className={styles.groupFilters} aria-label="对阵结果">
      {(Object.keys(groupNames) as Group[]).map(key =>
        <button key={key} data-result={key} aria-pressed={key === group}
          onClick={() => { setGroup(key); setExpanded(false); }}>{groupNames[key]} <b>{counts[key]}</b></button>)}
    </div>
    </div>
    <div className={styles.cardGrid}>
      {shown.map(({ pair, rate, games, bucket }) =>
        <button className={styles.statTile} key={pair.code} data-low={games < 20} onClick={() => select(pair.code)}>
          <span className={styles.artFrame}>
            <StatCardArt code={pair.code} />
            <span className={styles.orderRates}><TurnOrderRate first pair={pair} /><TurnOrderRate pair={pair} /></span>
          </span>
          <span className={styles.tileBody}>
            <strong>{pair.mirror ? "镜像对局" : nameOf(pair.code)}</strong><small>{pair.code}</small>
            <span className={styles.tileLine}><b data-result={bucket}>{pair.mirror && side === "all" ? "镜像" : pct(rate)}</b>
              <span>{games.toLocaleString()} 场</span></span>
            <small>{[pair.averageTurns != null ? "平均 " + pair.averageTurns.toFixed(1) + " 回合" : "", games < 20 ? "低样本" : ""].filter(Boolean).join(" · ")}</small>
          </span>
        </button>)}
    </div>
    {!shown.length && <p>当前条件下没有符合的对手。</p>}
    {filtered.length > limit && <button className={styles.expand} aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "收起对手" : "显示全部 " + filtered.length + " 位对手"}</button>}
  </section>;
}

function CopiesChart({ card }: { card: Decks["cards"][number] }) {
  if (!card.copyCounts) return <small>暂无张数分布</small>;
  const copies = [...new Set([1, 2, 3, 4, ...Object.keys(card.copyCounts).map(Number)])].sort((a, b) => a - b);
  const peak = Math.max(...Object.values(card.copyCounts), 1);
  const label = (n: number) => n + " 张 · " + (card.copyCounts?.[n] ?? 0) + " 份 · " + ratio(card.copyCounts?.[n] ?? 0, card.games);
  return <span className={styles.copyChart} role="img" aria-label={"含此卡牌表的张数分布，" + copies.map(label).join("，")}>
    {copies.map(n => <span key={n} title={label(n)}><i style={{ height: ((card.copyCounts?.[n] ?? 0) / peak * 30) + "px" }} />
      <small>{n}</small></span>)}
  </span>;
}

export function DeckGallery({ data }: { data: Decks }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? data.cards : data.cards.slice(0, 21);
  return <section aria-label="常用单卡" className={styles.gallerySection}>
    <h3>常用单卡</h3>
    <p>完整牌表样本 {data.samples.toLocaleString()} 份{data.since && " · 自 " + data.since + " 起"}。柱图为含此卡牌表的投入张数分布。</p>
    <div className={styles.cardGrid}>
      {shown.map(card => <article className={styles.statTile} key={card.code}>
        <div className={styles.artFrame}><StatCardArt code={card.code} />
          <span className={styles.inclusion} title={card.games.toLocaleString() + " 份牌表投入，平均 " + (card.copies / card.games).toFixed(2) + " 张"}>
            <b>{ratio(card.games, data.samples)}</b> 投入率</span>
        </div>
        <div className={styles.tileBody}><strong>{nameOf(card.code)}</strong><small>{card.code}</small>
          <CopiesChart card={card} />
        </div>
      </article>)}
    </div>
    {!shown.length && <p>该范围尚无完整牌表记录。</p>}
    {data.cards.length > 21 && <button className={styles.expand} aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "收起单卡" : "显示全部 " + data.cards.length + " 张单卡"}</button>}
  </section>;
}
