"use client";

import { useEffect, useState } from "react";
import { HOME_DECK_TEMPLATES } from "@/data/homeEditorial.mjs";
import { publishedMetaDecks, publishedDeckLink, type PublishedMetaDeck } from "@/lib/publishedMetaDeck";
import {
  type Decks,
  type Opening,
  type Overview,
  type LeaderRow,
  type Pair,
  type Navigate,
  type Report,
  matchesCode,
  nameOf,
  pct,
  ratio,
  sections,
  useReport,
} from "@/lib/metaStats";
import { CardLabel, Kpis, Select, Trend } from "./MetaStatsParts";
import styles from "./MetaStats.module.css";

function DeckReport({ code, data }: { code: string; data: Decks }) {
  const [publicIds, setPublicIds] = useState<Record<string, string>>({});
  const templates = HOME_DECK_TEMPLATES.filter((t) => t.leader === code);
  const [publications, setPublications] = useState<PublishedMetaDeck[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    setPublications([]);
    void publishedMetaDecks(code, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setPublications(data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [code]);
  useEffect(() => {
    let current = true;
    void Promise.all(
      HOME_DECK_TEMPLATES.filter((t) => t.leader === code).map(async (t) => {
        const key = t.entries
          .flatMap(([id, n]) => Array<string>(n).fill(id))
          .sort()
          .join(",");
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
        return [Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(""), t.id];
      }),
    )
      .then((pairs) => {
        if (current) setPublicIds(Object.fromEntries(pairs));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [code]);
  return (
    <>
      <h3>常用单卡</h3>
      <p>
        完整牌表样本 {data.samples.toLocaleString()} 份{data.since && " · 自 " + data.since + " 起"}
      </p>
      {data.samples > 0 ? (
        <table>
          <thead>
            <tr>
              <th>卡牌</th>
              <th>投入率</th>
              <th>投入时平均张数</th>
              <th>含该卡样本</th>
            </tr>
          </thead>
          <tbody>
            {data.cards.map((c) => (
              <tr key={c.code}>
                <th>
                  <CardLabel code={c.code} />
                </th>
                <td>{ratio(c.games, data.samples)}</td>
                <td>{(c.copies / c.games).toFixed(2)}</td>
                <td>{c.games}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>该范围尚无完整牌表记录。</p>
      )}
      <h3>热门构筑</h3>
      <small>同一张数配置至少由 3 位玩家使用后计入。</small>
      {data.builds.length ? (
        <table>
          <thead>
            <tr>
              <th>构筑</th>
              <th>场数</th>
              <th>玩家数</th>
              <th>胜率</th>
            </tr>
          </thead>
          <tbody>
            {data.builds.map((b, i) => {
              const template = templates.find((t) => t.id === publicIds[b.signature]);
              const pub = publications.find((p) => p.signature === b.signature);
              const href = pub
                ? publishedDeckLink(code, b.signature)
                : template
                  ? "/home?view=builder&template=" + encodeURIComponent(template.id)
                  : null;
              return (
                <tr key={b.signature}>
                  <th>
                    {href ? (
                      <a href={href}>{pub?.title ?? template?.title} · 在组卡器打开</a>
                    ) : (
                      "构筑 " + (i + 1)
                    )}
                  </th>
                  <td>{b.games}</td>
                  <td>{b.players}</td>
                  <td>{ratio(b.wins, b.games)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p>尚无达到展示人数的构筑。</p>
      )}
      {(templates.length > 0 || publications.length > 0) && (
        <>
          <h3>公开参考牌表</h3>
          {templates.map((t) => (
            <a
              key={t.id}
              className={styles.link}
              href={"/home?view=builder&template=" + encodeURIComponent(t.id)}
            >
              {t.title} · 在组卡器打开
            </a>
          ))}
          {publications.map((p) => (
            <a key={p.signature} className={styles.link} href={publishedDeckLink(code, p.signature)}>
              {p.title} · 在组卡器打开
            </a>
          ))}
        </>
      )}
    </>
  );
}

function OpeningReport({ data }: { data: Opening }) {
  const [first, setFirst] = useState(true);
  const [turn, setTurn] = useState(1);
  const t = data.turns.find((x) => x.turn === turn && x.first === first);
  return (
    <>
      <Kpis
        items={[
          ["最终起手样本", data.hands],
          ["换牌决定样本", data.samples],
          ["整手重抽率", ratio(data.redraws, data.samples)],
        ]}
      />
      <p>
        最终起手自 {data.handSince ?? "暂无记录"} · 换牌与出牌自 {data.since ?? "暂无记录"}
      </p>
      <h3>起手分布</h3>
      {data.cards.length ? (
        <table>
          <thead>
            <tr>
              <th>卡牌</th>
              <th>初始抓到率</th>
              <th title="初始抓到该牌的样本中，玩家保留整手的比例">含此卡时整手保留率</th>
              <th>最终起手出现率</th>
            </tr>
          </thead>
          <tbody>
            {data.cards.map((c) => (
              <tr key={c.code}>
                <th>
                  <CardLabel code={c.code} />
                </th>
                <td>{ratio(c.initial, data.samples)}</td>
                <td>{ratio(c.kept, c.initial)}</td>
                <td>{ratio(c.final, data.hands)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>该范围尚无起手样本。</p>
      )}
      <h3>逐回合出牌</h3>
      <div className={styles.controls}>
        <Select
          label="行动顺序"
          value={first ? "1" : "2"}
          options={{ 1: "先手", 2: "后手" }}
          change={(v) => setFirst(v === "1")}
        />
        <Select
          label="自己的回合"
          value={String(turn)}
          options={Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [n, "第 " + n + " 回合"]))}
          change={(v) => setTurn(+v)}
        />
      </div>
      {t ? (
        <>
          <p>到达本回合的样本 {t.samples} 份</p>
          <div className={styles.columns}>
            {[
              ["常用卡牌", t.cards],
              ["出牌组合", t.combos],
            ].map(([label, list]) => (
              <section key={String(label)}>
                <h4>{String(label)}</h4>
                {(list as typeof t.cards).length ? (
                  (list as typeof t.cards).map((c) => (
                    <div className={styles.line} key={c.code}>
                      <span>{c.code.split(" → ").map(nameOf).join(" → ")}</span>
                      <b>{ratio(c.count, t.samples)}</b>
                    </div>
                  ))
                ) : (
                  <p>没有记录到主动出牌。</p>
                )}
              </section>
            ))}
          </div>
        </>
      ) : (
        <p>该回合暂无出牌样本。</p>
      )}
    </>
  );
}

export default function MetaLeaderAnalysis({
  leader,
  tab,
  query,
  expired,
  navigate,
  onPair,
}: {
  leader: LeaderRow;
  tab: keyof typeof sections;
  query: string;
  expired: () => void;
  navigate: Navigate;
  onPair: (a: string, b: string) => void;
}) {
  const { report, error } = useReport<Overview | Pair[] | Decks | Opening>(
    query + "&section=" + tab + "&leader=" + encodeURIComponent(leader.code),
    expired,
  );
  const [keyword, setKeyword] = useState("");
  const [group, setGroup] = useState("all");
  const [side, setSide] = useState("all");
  const overview = (report as Report<Overview> | undefined)?.data;
  const pairList = (report as Report<Pair[]> | undefined)?.data;
  const pairButton = (p: Pair) => (
    <button key={p.code} className={styles.listRow} onClick={() => onPair(leader.code, p.code)}>
      <CardLabel code={p.code} />
      <span>
        {p.mirror ? "镜像" : pct(p.rate)} · {p.games} 场
      </span>
    </button>
  );
  return (
    <>
      <div className={styles.leaderHeader}>
        <CardLabel code={leader.code} />
        <div className={styles.tabs}>
          {Object.entries(sections).map(([key, label]) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => navigate({ sub: key, opponent: null })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p role="status">{error}</p>
      ) : !report ? (
        <p role="status">正在读取统计快照…</p>
      ) : !report.data ? (
        <p>当前范围暂无记录。</p>
      ) : tab === "overview" && overview ? (
        <>
          <Kpis
            items={[
              ["有效出场", leader.games],
              ["使用率", pct(leader.usage)],
              ["独立玩家", leader.players],
              ["总胜率", pct(leader.rate)],
              ["先手胜率", pct(leader.firstRate)],
              ["后手胜率", pct(leader.secondRate)],
            ]}
          />
          <div className={styles.columns}>
            <Trend rows={overview.trend} metric="usage" title="每日使用率" />
            <Trend rows={overview.trend} metric="rate" title="每日胜率" />
          </div>
          <div className={styles.columns}>
            {(
              [
                ["最常遇到", overview.common],
                ["优势对手", overview.favored],
                ["劣势对手", overview.unfavored],
              ] as [string, Pair[]][]
            ).map(([label, list]) => (
              <section key={label}>
                <h3>{label}</h3>
                {list.length ? list.map(pairButton) : <p>暂无符合条件的对手。</p>}
              </section>
            ))}
          </div>
        </>
      ) : tab === "pairs" && pairList ? (
        <>
          <div className={styles.controls}>
            <input
              aria-label="搜索对手"
              placeholder="搜索对手名称或卡号"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <Select
              label="对阵结果"
              value={group}
              change={setGroup}
              options={{ all: "全部对手", up: "优势", even: "均势", down: "劣势", mirror: "镜像" }}
            />
            <Select
              label="对局顺序"
              value={side}
              change={setSide}
              options={{ all: "全部顺序", first: "我方先手", second: "我方后手" }}
            />
          </div>
          <table>
            <thead>
              <tr>
                <th>对手</th>
                <th>样本</th>
                <th>胜率</th>
                <th>先手胜率</th>
                <th>后手胜率</th>
              </tr>
            </thead>
            <tbody>
              {pairList
                .filter((p) => matchesCode(p.code, keyword))
                .map((p) => {
                  const rate = side === "first" ? p.firstRate : side === "second" ? p.secondRate : p.rate;
                  const games = side === "first" ? p.firstGames : side === "second" ? p.secondGames : p.games;
                  const bucket = p.mirror
                    ? "mirror"
                    : games < 20 || rate == null
                      ? "low"
                      : rate > 0.52
                        ? "up"
                        : rate < 0.48
                          ? "down"
                          : "even";
                  if ((group !== "all" && bucket !== group) || games === 0) return null;
                  return (
                    <tr key={p.code}>
                      <th>
                        <button onClick={() => onPair(leader.code, p.code)}>
                          <CardLabel code={p.code} />
                        </button>
                      </th>
                      <td>
                        {games}
                        {games < 20 ? " · 低样本" : ""}
                      </td>
                      <td>{p.mirror && side === "all" ? "镜像" : pct(rate)}</td>
                      <td>{pct(p.firstRate)}</td>
                      <td>{pct(p.secondRate)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </>
      ) : tab === "decks" ? (
        <DeckReport code={leader.code} data={report.data as Decks} />
      ) : tab === "opening" ? (
        <OpeningReport data={report.data as Opening} />
      ) : null}
    </>
  );
}
