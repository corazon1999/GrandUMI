"use client";

import Link from "next/link";
import { useState } from "react";
import { Trophy } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/ui/SiteChrome";
import { resultsHref } from "@/lib/tournamentResults";
import type { TournamentDetail } from "@/types/tournament";

export const resultActions = {
  publishResults: "仅公开赛果",
  publishResultsWithDecks: "公开赛果和已授权牌表",
  hideResults: "撤回赛果",
  shareAwardDeck: "授权展示我的牌表",
  hideAwardDeck: "撤回牌表授权",
};
type Action = keyof typeof resultActions;

export function ResultsLink({ id }: { id?: string }) {
  return <Link href={resultsHref(id)} prefetch={false} className={BTN_SECONDARY}>
    <Trophy size={16} aria-hidden="true" />{id ? "查看公开页" : "历届冠军"}
  </Link>;
}

export function ResultControls({ tournament: t, busy, onAction }: {
  tournament: TournamentDetail;
  busy: boolean;
  onAction: (action: Action) => Promise<unknown>;
}) {
  const [pending, setPending] = useState<Action | null>(null);
  const visibility = t.resultVisibility ?? "private";
  const published = visibility === "results" || visibility === "decks";
  const mine = t.standings.find(s => s.account === t.mine?.account);
  const eligible = mine?.placement != null && mine.placement <= 3 && ["active", "eliminated"].includes(mine.status);
  const host = t.canHost || t.canManage;
  if (!host && !eligible && !published && !t.sharingMyAwardDeck) return null;

  const act = (action: Action) =>
    <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={() => {
      if (action === "hideResults" || action === "hideAwardDeck") void onAction(action);
      else setPending(action);
    }}>{resultActions[action]}</button>;

  return <section aria-label="赛后公开设置" className="space-y-3 rounded-xl border border-outline bg-surface p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-title-md font-bold">公开赛果 · {published ? visibility === "decks" ? "含已授权牌表" : "仅赛果" : "未发布"}</h2>
      {published && <ResultsLink id={t.id} />}
    </div>
    {host && <div className="flex flex-wrap gap-2">
      {visibility !== "results" && act("publishResults")}
      {visibility !== "decks" && act("publishResultsWithDecks")}
      {published && act("hideResults")}
    </div>}
    {(eligible || t.sharingMyAwardDeck) && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline pt-3">
      <span className="text-body-sm">我的报名牌表 · {t.sharingMyAwardDeck
        ? visibility === "decks" ? "已公开" : "已授权，等待主办方公开"
        : "未授权，仅本人可授权"}</span>
      {act(t.sharingMyAwardDeck ? "hideAwardDeck" : "shareAwardDeck")}
    </div>}
    {pending && <Modal open title={resultActions[pending]} size="sm" onClose={() => setPending(null)}
      footer={<>
        <button type="button" className={BTN_SECONDARY} onClick={() => setPending(null)}>取消</button>
        <button type="button" className={BTN_PRIMARY} disabled={busy}
          onClick={() => { setPending(null); void onAction(pending); }}>确认{pending === "shareAwardDeck" ? "授权" : "发布"}</button>
      </>}>
      <p className="text-body-md leading-7">{pending === "shareAwardDeck"
        ? "授权后，主办方可在本场赛果中向所有访客展示你的报名领航、主牌卡号和数量。你可以随时撤回授权。"
        : "发布后，访客无需登录即可查看赛事名、开赛日期、赛制、选手昵称、领航、名次、战绩和淘汰对阵。" +
          (pending === "publishResultsWithDecks" ? "前三名（含并列）本人授权的报名牌表也会公开。" : "不展示完整牌表。")}
      </p>
    </Modal>}
  </section>;
}
