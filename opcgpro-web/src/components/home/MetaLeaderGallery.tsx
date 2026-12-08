import { useState } from "react";
import { getCard } from "@/data/CardLoader";
import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { advanceImageFallback, catalogImageSrcSet, displaySrc, thumbSrc } from "@/lib/sprite";
import { matchesCode, nameOf, pct, ratio, type Decks, type Pair } from "@/lib/metaStats";
import { Select } from "./MetaStatsParts";
import { EMPTY } from "@/components/ui/SiteChrome";

/**
 * Leader 分析的卡牌图鉴网格。
 * 外观对齐 Stitch 参考稿：卡图在上（2:3 裁切），下方 3 行信息；
 * 先/后手胜率叠在卡图底部，投入率叠在构筑卡图底部。
 */

export function StatCardArt({ code, portrait = false }: { code: string; portrait?: boolean }) {
  useCardArtVersion();
  const card = getCard(code);
  const source = card?.sprite || card?.sprites?.[0] || card?.image;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="block size-full object-cover"
      alt=""
      loading={portrait ? "eager" : "lazy"}
      src={portrait ? displaySrc(source) : thumbSrc(source)}
      srcSet={source ? catalogImageSrcSet(source) : undefined}
      sizes={portrait ? "(max-width: 760px) 25vw, 208px" : "(max-width: 760px) 33vw, 158px"}
      onError={({ currentTarget }) => {
        currentTarget.removeAttribute("srcset");
        advanceImageFallback(currentTarget, [displaySrc(source), thumbSrc(source), source, card?.image]);
      }}
    />
  );
}

const groupNames = { all: "全部", up: "优势", even: "均势", down: "劣势", mirror: "镜像", low: "低样本" };
type Group = keyof typeof groupNames;

const GROUP_TONE: Record<Group, string> = {
  all: "text-on-surface",
  up: "text-success",
  even: "text-on-surface-muted",
  down: "text-error",
  mirror: "text-primary",
  low: "text-on-surface-muted",
};

function groupOf(rate: number | null, games: number): Group {
  if (games < 20 || rate == null) return "low";
  if (rate > 0.52) return "up";
  if (rate < 0.48) return "down";
  return "even";
}

const CHIP_BASE =
  "inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-label-sm transition-colors duration-state-change " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const CHIP_IDLE = CHIP_BASE + " border-outline bg-surface text-on-surface hover:bg-surface-subtle";
const CHIP_ACTIVE = CHIP_BASE + " border-primary bg-primary text-on-primary shadow-sm";

const TILE =
  "flex min-w-0 flex-col overflow-hidden rounded-[8px] border border-outline bg-surface text-left shadow-sm " +
  "transition-[border-color,box-shadow] duration-state-change hover:border-primary hover:shadow-md " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function TurnOrderRate({ first, pair }: { first?: boolean; pair: Pair }) {
  const rate = first ? pair.firstRate : pair.secondRate;
  const games = first ? pair.firstGames : pair.secondGames;
  const tone = groupOf(rate, games);
  return (
    <span
      className={
        "flex-1 px-1.5 py-0.5 text-center font-mono text-[10px] tabular-nums " +
        (tone === "up" ? "bg-success/85" : tone === "down" ? "bg-error/80" : "bg-on-surface/75") +
        " text-white"
      }
      title={games.toLocaleString() + " 场"}
    >
      {first ? "先手" : "后手"}
      <b className="block text-[13px] leading-tight">{pct(rate)}</b>
    </span>
  );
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
  return (
    <section aria-label="对阵分析" className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-outline pb-3">
        <h3 className="font-display text-title-md text-on-surface">对阵分析</h3>
        <span className="text-label-sm text-on-surface-muted">按交手场次排序，少于 20 场标为低样本</span>
      </div>
      <div className="mt-3 flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[220px] flex-1 flex-col gap-1">
            <span className="text-label-sm text-on-surface-muted">搜索对手</span>
            <input
              aria-label="搜索对手"
              placeholder="对手名称或卡号"
              value={keyword}
              onChange={e => { setKeyword(e.target.value); setExpanded(false); }}
              className="min-h-11 w-full rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface outline-none transition-[border-color] placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:ring-0"
            />
          </label>
          <Select label="对局顺序" value={side} options={{ all: "全部顺序", first: "我方先手", second: "我方后手" }}
            change={value => { setSide(value); setExpanded(false); }} />
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label="对阵结果">
          {(Object.keys(groupNames) as Group[]).map(key =>
            <button key={key} type="button" aria-pressed={key === group}
              onClick={() => { setGroup(key); setExpanded(false); }}
              className={key === group ? CHIP_ACTIVE : CHIP_IDLE}>
              {groupNames[key]} <b className={"font-mono tabular-nums " + (key === group ? "text-on-primary" : GROUP_TONE[key])}>{counts[key]}</b>
            </button>)}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map(({ pair, rate, games, bucket }) =>
            <button className={TILE} key={pair.code} onClick={() => select(pair.code)}>
              <span className="relative block bg-surface-subtle" style={{ aspectRatio: "2 / 3" }}>
                <StatCardArt code={pair.code} />
                <span className="absolute inset-x-0 bottom-0 flex">
                  <TurnOrderRate first pair={pair} />
                  <TurnOrderRate pair={pair} />
                </span>
              </span>
              <span className="flex flex-col gap-0.5 p-2">
                <strong className="truncate text-label-sm text-on-surface">{pair.mirror ? "镜像对局" : nameOf(pair.code)}</strong>
                <small className="font-mono text-mono-sm text-on-surface-muted">{pair.code}</small>
                <span className="mt-1 flex items-baseline justify-between gap-2">
                  <b className={"font-mono text-mono-md tabular-nums " + GROUP_TONE[bucket as Group]}>
                    {pair.mirror && side === "all" ? "镜像" : pct(rate)}
                  </b>
                  <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">{games.toLocaleString()} 场</span>
                </span>
                <small className="text-label-sm text-on-surface-muted">
                  {[pair.averageTurns != null ? "平均 " + pair.averageTurns.toFixed(1) + " 回合" : "", games < 20 ? "低样本" : ""].filter(Boolean).join(" · ")}
                </small>
              </span>
            </button>)}
        </div>
        {!shown.length && <p className="py-8 text-center text-body-sm text-on-surface-muted">当前条件下没有符合的对手。</p>}
        {filtered.length > limit && (
          <button className={CHIP_IDLE + " mx-auto"} aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            {expanded ? "收起对手" : "显示全部 " + filtered.length + " 位对手"}
          </button>
        )}
      </div>
    </section>
  );
}

function CopiesChart({ card }: { card: Decks["cards"][number] }) {
  if (!card.copyCounts) return <small className="text-label-sm text-on-surface-muted">暂无张数分布</small>;
  const copies = [...new Set([1, 2, 3, 4, ...Object.keys(card.copyCounts).map(Number)])].sort((a, b) => a - b);
  const peak = Math.max(...Object.values(card.copyCounts), 1);
  const label = (n: number) => n + " 张 · " + (card.copyCounts?.[n] ?? 0) + " 份 · " + ratio(card.copyCounts?.[n] ?? 0, card.games);
  return (
    <span className="mt-1 flex h-11 gap-0.5 overflow-x-auto" role="img" aria-label={"含此卡牌表的张数分布，" + copies.map(label).join("，")}>
      {copies.map(n => (
        <span key={n} className="flex min-w-3 flex-1 flex-col justify-end text-center" title={label(n)}>
          <i className="block max-h-8 rounded-t-[2px] bg-primary" style={{ height: ((card.copyCounts?.[n] ?? 0) / peak * 30) + "px" }} />
          <small className="border-t border-outline font-mono text-mono-sm text-on-surface-muted">{n}</small>
        </span>
      ))}
    </span>
  );
}

export function DeckGallery({ data }: { data: Decks }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? data.cards : data.cards.slice(0, 21);
  return (
    <section aria-label="常用单卡" className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-outline pb-3">
        <h3 className="font-display text-title-md text-on-surface">常用单卡</h3>
        <span className="text-label-sm text-on-surface-muted">
          完整牌表样本 {data.samples.toLocaleString()} 份{data.since ? " · 自 " + data.since + " 起" : ""} · 柱图为投入张数分布
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {shown.map(card => (
          <article className={TILE} key={card.code}>
            <span className="relative block bg-surface-subtle" style={{ aspectRatio: "2 / 3" }}>
              <StatCardArt code={card.code} />
              <span
                className="absolute inset-x-0 bottom-0 flex items-baseline justify-between bg-on-surface/75 px-1.5 py-0.5 font-mono text-[10px] text-white"
                title={card.games.toLocaleString() + " 份牌表投入，平均 " + (card.copies / card.games).toFixed(2) + " 张"}
              >
                <b className="text-[13px]">{ratio(card.games, data.samples)}</b>
                <span>投入率</span>
              </span>
            </span>
            <div className="flex flex-col gap-0.5 p-2">
              <strong className="truncate text-label-sm text-on-surface">{nameOf(card.code)}</strong>
              <small className="font-mono text-mono-sm text-on-surface-muted">{card.code}</small>
              <CopiesChart card={card} />
            </div>
          </article>))}
      </div>
      {!shown.length && <p className="py-8 text-center text-body-sm text-on-surface-muted">该范围尚无完整牌表记录。{EMPTY}</p>}
      {data.cards.length > 21 && (
        <button className={CHIP_IDLE + " mx-auto mt-3"} aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起单卡" : "显示全部 " + data.cards.length + " 张单卡"}
        </button>
      )}
    </section>
  );
}
