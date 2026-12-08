"use client";

import { Component } from "react";
import dynamic from "next/dynamic";
import { BTN_PRIMARY, PageHeader, PageShell } from "@/components/ui/SiteChrome";
import { tournamentHref } from "@/lib/tournamentHref";

const TournamentPanel = dynamic(() => import("./TournamentPanel"), {
  loading: () => (
    <PageShell className="flex flex-col gap-4 py-6">
      <PageHeader title="赛事大厅" />
      <p role="status" className="text-body-sm text-on-surface-muted">正在加载赛事页面…</p>
    </PageShell>
  ),
});

export default class TournamentView extends Component<{ tournamentId?: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { tournamentId } = this.props;
    if (!this.state.failed) return <TournamentPanel initialTournamentId={tournamentId} />;

    return (
      <PageShell className="flex flex-col items-start gap-4 py-6">
        <PageHeader title="赛事大厅" />
        <p role="alert" className="text-body-sm text-on-surface-muted">赛事页面加载失败，请重新加载。</p>
        {/* 整页导航清除本次脚本加载失败的缓存，并由入口选择当前网页构建。 */}
        <a className={BTN_PRIMARY} href={tournamentHref(tournamentId)}>重新加载赛事</a>
      </PageShell>
    );
  }
}
