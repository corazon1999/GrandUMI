"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SelectField } from "@/components/ui/FormControls";
import { showMessage } from "@/components/ui/MessageBox";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore, type AdminHexCatalogState } from "@/store/netStore";
import type {
  AdminDeploymentEnvironment,
  AdminHexCatalogEnvironmentState,
  HexTierSnapshot,
} from "@/types/net";

const tierLabels: Record<HexTierSnapshot, string> = {
  Silver: "银色",
  Gold: "金色",
  Rainbow: "棱彩",
};

const tierStyles: Record<HexTierSnapshot, string> = {
  Silver: "border-slate-500/70 bg-slate-500/10 text-on-surface",
  Gold: "border-amber-500/70 bg-amber-500/10 text-amber-200",
  Rainbow: "border-fuchsia-500/70 bg-fuchsia-500/10 text-fuchsia-200",
};

const deploymentLabels: Record<AdminHexCatalogEnvironmentState["deployment"]["state"], string> = {
  idle: "待命",
  queued: "已排队",
  running: "发布中",
  success: "已完成",
  failed: "失败",
  unavailable: "不可用",
};

type TierFilter = "all" | HexTierSnapshot;

function shortDigest(digest: string): string {
  if (!digest) return "—";
  return digest.startsWith("sha256:") ? digest.slice(7, 19) : digest.slice(0, 12);
}

function formatTime(value?: number | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function entryTierMap(state: AdminHexCatalogEnvironmentState, source: "draft" | "active") {
  return Object.fromEntries(state.entries.map((entry) => [
    entry.id,
    source === "draft" ? entry.tier : entry.activeTier,
  ])) as Record<number, HexTierSnapshot>;
}

export default function AdminHexCatalogPanel({ previewState }: { previewState?: AdminHexCatalogState }) {
  const connState = useNetStore((state) => state.connState);
  const storeCatalog = useNetStore((state) => state.adminHexCatalog);
  const approval = useNetStore((state) => state.operationsWorkbench.approval);
  const setApproval = useNetStore((state) => state.setAdminApproval);
  const [environment, setEnvironment] = useState<AdminDeploymentEnvironment>("test");
  const [tiers, setTiers] = useState<Record<number, HexTierSnapshot>>({});
  const [query, setQuery] = useState("");
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [pending, setPending] = useState<"save" | "publish" | null>(null);
  const sourceKeyRef = useRef("");
  const pendingTimerRef = useRef<number | null>(null);
  const catalog = previewState ?? storeCatalog;
  const selected = catalog[environment];
  const previewOnly = previewState !== undefined;
  const connected = previewOnly || connState === "connected";

  const sourceKey = selected
    ? `${environment}:${selected.draftRevision}:${selected.draftDigest}:${selected.activeRevision}:${selected.activeDigest}`
    : `${environment}:empty`;

  useEffect(() => {
    if (!connected || previewOnly) return;
    HomeRequest.requestAdminHexCatalog();
    const timer = window.setInterval(() => HomeRequest.requestAdminHexCatalog(), 5_000);
    return () => window.clearInterval(timer);
  }, [connected, previewOnly]);

  useEffect(() => {
    if (!selected || sourceKeyRef.current === sourceKey) return;
    sourceKeyRef.current = sourceKey;
    setTiers(entryTierMap(selected, "draft"));
    setPending(null);
    if (pendingTimerRef.current) window.clearTimeout(pendingTimerRef.current);
  }, [selected, sourceKey]);

  useEffect(() => () => {
    if (pendingTimerRef.current) window.clearTimeout(pendingTimerRef.current);
  }, []);

  const sortedEntries = useMemo(
    () => [...(selected?.entries ?? [])].sort((left, right) => left.id - right.id),
    [selected?.entries],
  );
  const dirty = selected
    ? sortedEntries.some((entry) => tiers[entry.id] !== entry.tier)
    : false;
  const regularCounts = useMemo(() => {
    const counts: Record<HexTierSnapshot, number> = { Silver: 0, Gold: 0, Rainbow: 0 };
    for (const entry of sortedEntries) {
      if (!entry.alternative) counts[tiers[entry.id] ?? entry.tier] += 1;
    }
    return counts;
  }, [sortedEntries, tiers]);
  const hasEmptyRegularPool = (Object.keys(regularCounts) as HexTierSnapshot[])
    .some((tier) => regularCounts[tier] === 0);
  const visibleEntries = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("zh-CN");
    return sortedEntries.filter((entry) => {
      const tier = tiers[entry.id] ?? entry.tier;
      if (tierFilter !== "all" && tier !== tierFilter) return false;
      return !normalized
        || entry.name.toLocaleLowerCase("zh-CN").includes(normalized)
        || entry.description.toLocaleLowerCase("zh-CN").includes(normalized)
        || String(entry.id).includes(normalized);
    });
  }, [query, sortedEntries, tierFilter, tiers]);

  const baseChanged = selected
    ? (selected.baseActiveRevision !== selected.activeRevision
      || selected.baseActiveDigest !== selected.activeDigest)
      && selected.draftDigest !== selected.activeDigest
    : false;
  const draftMatchesActive = selected?.draftDigest === selected?.activeDigest;
  const deploymentBusy = selected?.deployment.state === "queued" || selected?.deployment.state === "running";
  const approvalTarget = selected
    ? `${environment}:draft-${selected.draftRevision}:${selected.draftDigest}`
    : "";
  const hasApproval = approval?.operation === "publish_hex_catalog"
    && approval.target === approvalTarget
    && approval.expiresAt > Date.now();

  const armPendingTimeout = (action: "save" | "publish") => {
    setPending(action);
    if (pendingTimerRef.current) window.clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current = window.setTimeout(() => setPending(null), 3_000);
  };

  const saveDraft = () => {
    if (!selected || !dirty) return;
    if (previewOnly) return;
    const sent = HomeRequest.saveAdminHexCatalog(
      environment,
      selected.draftRevision,
      selected.activeRevision,
      sortedEntries.map((entry) => ({ id: entry.id, tier: tiers[entry.id] ?? entry.tier })),
    );
    if (!sent) {
      showMessage("服务器未连接，海克斯草稿没有保存", "error");
      return;
    }
    setApproval(null);
    armPendingTimeout("save");
  };

  const publish = () => {
    if (!selected || dirty || hasEmptyRegularPool || baseChanged || draftMatchesActive || selected.draftRevision < 1) return;
    if (previewOnly) return;
    if (!hasApproval) {
      if (!HomeRequest.requestAdminApproval("publish_hex_catalog", approvalTarget)) {
        showMessage("服务器未连接，无法申请发布凭证", "error");
      }
      return;
    }
    const environmentName = environment === "production" ? "正式服" : "测试服";
    const confirmed = window.confirm(
      `确认把草稿 v${selected.draftRevision} 发布到${environmentName}？\n\n`
      + "只会原子替换海克斯品质配置，不会发布网站或代码，也不会重启服务。"
      + (environment === "production" ? "这是正式服写操作。" : ""),
    );
    if (!confirmed) return;
    const sent = HomeRequest.publishAdminHexCatalog(
      environment,
      selected.draftRevision,
      selected.draftDigest,
      { challengeId: approval!.challengeId, confirmationToken: approval!.confirmationToken },
    );
    if (!sent) {
      showMessage("服务器未连接，海克斯配置没有进入发布队列", "error");
      return;
    }
    setApproval(null);
    armPendingTimeout("publish");
  };

  const publishDisabled = !connected
    || !catalog.deploymentAvailable
    || !selected
    || dirty
    || hasEmptyRegularPool
    || baseChanged
    || draftMatchesActive
    || selected.draftRevision < 1
    || deploymentBusy
    || pending !== null;

  return (
    <section
      aria-label="海克斯品质管理"
      data-admin-hex-catalog
      className="overflow-x-hidden rounded-md border border-outline bg-surface p-3 pb-[max(1rem,var(--layout-safe-bottom,env(safe-area-inset-bottom)))] @[640px]:p-5"
    >
      <div className="flex flex-col gap-4 @[700px]:flex-row @[700px]:items-start @[700px]:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">HEX CATALOG</p>
          <h2 className="mt-1 text-lg font-black text-on-surface">海克斯品质面板</h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-on-surface-muted">
            编辑当前目录并先保存草稿，再通过一次性凭证发布到指定环境。强化万用瞄准镜已退役，不再进入调配和新房间；尊我为王保留在备用池，不参与普通选秀或随机质变。三个常规品质池均至少保留 1 项即可发布。激活只影响发布后新建的房间；进行中房间与恢复重放继续使用各自锁定版本。
          </p>
        </div>
        <button
          type="button"
          onClick={() => { if (!previewOnly) HomeRequest.requestAdminHexCatalog(); }}
          disabled={!connected || pending !== null}
          className="min-h-11 shrink-0 rounded-md border border-outline bg-surface px-4 text-sm font-bold text-on-surface hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50"
        >
          刷新配置
        </button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label="目标环境">
        {(["test", "production"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={environment === value}
            onClick={() => {
              setEnvironment(value);
              setQuery("");
              setTierFilter("all");
              setPending(null);
            }}
            className={`min-h-11 rounded-xl border px-3 text-sm font-black ${environment === value
              ? "border-primary bg-primary text-on-primary"
              : "border-outline bg-surface text-on-surface-muted hover:border-outline-strong"}`}
          >
            {value === "production" ? "正式服" : "测试服"}
          </button>
        ))}
      </div>

      {!selected ? (
        <p className="mt-4 rounded-xl border border-dashed border-outline px-4 py-8 text-center text-sm text-on-surface-muted">
          {connected ? "正在读取服务端权威配置…" : "连接服务器后可管理海克斯品质。"}
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 @[660px]:grid-cols-2">
            <article className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
              <p className="text-xs font-black text-success">当前已发布</p>
              <p className="mt-1 text-sm font-bold text-on-surface">v{selected.activeRevision} · {shortDigest(selected.activeDigest)}</p>
              <p className="mt-1 text-[11px] leading-5 text-on-surface-muted">{selected.activePublishedBy ?? "内置配置"} · {formatTime(selected.activePublishedAt)}</p>
            </article>
            <article className={`rounded-xl border p-3 ${baseChanged ? "border-red-500/35 bg-red-500/10" : "border-amber-500/35 bg-amber-500/10"}`}>
              <p className={`text-xs font-black ${baseChanged ? "text-error" : "text-warning"}`}>共享草稿</p>
              <p className="mt-1 text-sm font-bold text-on-surface">{selected.draftRevision > 0 ? `v${selected.draftRevision}` : "尚未保存"} · {shortDigest(selected.draftDigest)}</p>
              <p className="mt-1 text-[11px] leading-5 text-on-surface-muted">{selected.draftSavedBy ?? "跟随已发布配置"} · {formatTime(selected.draftSavedAt)}</p>
            </article>
          </div>

          {baseChanged && (
            <div className="mt-3 rounded-xl border border-error/40 bg-error/10 p-3 text-xs leading-5 text-error" role="alert">
              目标环境已发布版本在草稿保存后发生变化。请载入当前已发布品质、重新调整并保存，以免覆盖后来发布的配置。
            </div>
          )}

          <div className="mt-4 grid grid-cols-3 gap-2">
            {(["Silver", "Gold", "Rainbow"] as const).map((tier) => (
              <div key={tier} className={`rounded-xl border px-2 py-3 text-center ${tierStyles[tier]}`}>
                <p className="text-[11px] font-bold">{tierLabels[tier]}常规池</p>
                <p className="mt-1 text-lg font-black">{regularCounts[tier]}</p>
              </div>
            ))}
          </div>
          {hasEmptyRegularPool && (
            <p className="mt-2 text-xs font-bold leading-5 text-warning" role="status">当前调整可以保存为草稿；发布前，银色、金色、棱彩常规池均须至少保留 1 个海克斯。</p>
          )}

          <div className="mt-4 flex flex-col gap-2 @[620px]:flex-row">
            <label className="min-w-0 flex-1">
              <span className="sr-only">搜索海克斯</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="按编号、名称或效果搜索"
                className="min-h-11 w-full rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0"
              />
            </label>
            <label>
              <span className="sr-only">按品质筛选</span>
              <SelectField
                aria-label="按品质筛选"
                value={tierFilter}
                onChange={(event) => setTierFilter(event.target.value as TierFilter)}
                className="min-h-11 w-full px-0 text-sm"
                wrapperClassName="w-full @[620px]:w-36"
              >
                <option value="all">全部品质</option>
                <option value="Silver">银色</option>
                <option value="Gold">金色</option>
                <option value="Rainbow">棱彩</option>
              </SelectField>
            </label>
          </div>

          <div className="mt-4 grid gap-2 @[720px]:grid-cols-2">
            {visibleEntries.map((entry) => {
              const tier = tiers[entry.id] ?? entry.tier;
              const changed = tier !== entry.tier;
              return (
                <article
                  key={entry.id}
                  data-admin-hex-entry={entry.id}
                  className={`min-w-0 rounded-md border p-3 ${changed ? "border-primary bg-primary-tint" : "border-outline bg-surface-background"}`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-subtle text-sm font-black text-on-surface">{entry.id}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="break-words text-sm font-black text-on-surface">{entry.name}</h3>
                        {entry.alternative && <span className="rounded-full border border-sky-500/25 bg-sky-500/12 px-2 py-0.5 text-[10px] font-bold text-sky-200">备用池</span>}
                        {changed && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">已修改</span>}
                      </div>
                      <p className="mt-1 break-words text-[11px] leading-5 text-on-surface-muted">{entry.description}</p>
                    </div>
                  </div>
                  <label className="mt-3 flex min-h-11 items-center gap-3">
                    <span className="shrink-0 text-xs font-bold text-on-surface-muted">草稿品质</span>
                    <SelectField
                      aria-label={`${entry.name}草稿品质`}
                      value={tier}
                      onChange={(event) => setTiers((current) => ({
                        ...current,
                        [entry.id]: event.target.value as HexTierSnapshot,
                      }))}
                      className={`min-h-11 w-full min-w-0 px-0 text-sm font-black ${tierStyles[tier]}`}
                      wrapperClassName="min-w-0 flex-1"
                    >
                      <option className="bg-surface" value="Silver">银色</option>
                      <option className="bg-surface" value="Gold">金色</option>
                      <option className="bg-surface" value="Rainbow">棱彩</option>
                    </SelectField>
                  </label>
                  {entry.activeTier !== entry.tier && (
                    <p className="mt-2 break-words text-[11px] text-error">已发布品质：{tierLabels[entry.activeTier]}；共享草稿：{tierLabels[entry.tier]}</p>
                  )}
                </article>
              );
            })}
          </div>
          {visibleEntries.length === 0 && (
            <p className="mt-4 rounded-xl border border-dashed border-outline p-5 text-center text-xs text-on-surface-muted">没有符合条件的海克斯。</p>
          )}

          <div className="mt-4 grid gap-2 @[560px]:grid-cols-3">
            <button
              type="button"
              onClick={() => setTiers(entryTierMap(selected, "draft"))}
              disabled={!dirty || pending !== null}
              className="min-h-11 rounded-xl border border-outline px-3 text-sm font-bold text-on-surface hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40"
            >
              撤销未保存修改
            </button>
            <button
              type="button"
              onClick={() => setTiers(entryTierMap(selected, "active"))}
              disabled={pending !== null || sortedEntries.every((entry) => (tiers[entry.id] ?? entry.tier) === entry.activeTier)}
              className="min-h-11 rounded-xl border border-success/50 px-3 text-sm font-bold text-success hover:bg-success/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              载入当前已发布品质
            </button>
            <button
              type="button"
              onClick={saveDraft}
              disabled={!connected || !dirty || pending !== null}
              className="min-h-11 rounded-md bg-primary px-3 text-sm font-black text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
            >
              {pending === "save" ? "正在保存草稿…" : "保存共享草稿"}
            </button>
          </div>

          <article className={`mt-4 rounded-xl border p-4 ${environment === "production" ? "border-error/40 bg-error/10" : "border-primary/30 bg-primary-tint"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className={`text-sm font-black ${environment === "production" ? "text-error" : "text-primary"}`}>
                  一键发布品质配置到{environment === "production" ? "正式服" : "测试服"}
                </p>
                <p className="mt-1 text-xs text-on-surface-muted">{deploymentLabels[selected.deployment.state]} · {selected.deployment.message}</p>
              </div>
              <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-bold text-on-surface-muted">仅配置</span>
            </div>
            <button
              type="button"
              onClick={publish}
              disabled={publishDisabled}
              className={`mt-4 min-h-11 w-full rounded-md px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted ${environment === "production" ? "bg-error text-on-primary hover:opacity-90" : "bg-primary text-on-primary hover:bg-primary-hover"}`}
            >
              {deploymentBusy || pending === "publish"
                ? "品质配置发布处理中"
                : hasApproval
                  ? `二次确认并发布到${environment === "production" ? "正式服" : "测试服"}`
                  : `申请${environment === "production" ? "正式服" : "测试服"}配置发布凭证`}
            </button>
            <p className="mt-2 text-[11px] leading-5 text-on-surface-muted">
              必须先保存无冲突且三个常规品质池均非空的草稿。此按钮不会抓取 main、部署代码或重启服务；下方“版本发布”是完全独立的整站发布流程。
            </p>
          </article>
        </>
      )}
    </section>
  );
}
