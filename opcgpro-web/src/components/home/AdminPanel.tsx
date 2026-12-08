"use client";

import port from "./Campaign.module.css";
import PlayerName from "@/components/ui/PlayerName";
import { PillTabList } from "@/components/ui/PillTabList";
import { BTN_SECONDARY, PageHeader, PageShell, TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { showMessage } from "@/components/ui/MessageBox";
import { positionLineChartTooltip } from "@/lib/lineChartTooltip";
import { normalizeQq } from "@/lib/qqNumber.mjs";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import type {
  AdminDeploymentEnvironment,
  AdminDeploymentStatus,
  DailyActivePlayerPoint,
  DailyMatchCountPoint,
  OnlinePlayerPeakPoint,
} from "@/types/net";
import RulesetControlPanel from "./RulesetControlPanel";
import AdminHexCatalogPanel from "./AdminHexCatalogPanel";
import OperationsWorkbench from "./OperationsWorkbench";

type AdminPanelProps = {
  onOpenTournaments?: () => void;

  onOpenPlayers: () => void;
  onReturnToLobby: () => void;
  layoutVerification?: boolean;
};

type ExpandedTrend = "peak" | "dailyActive" | "matches" | null;

const ADMIN_TABS = [
  { id: "overview", label: "概览" },
  { id: "content", label: "内容管理" },
  { id: "operations", label: "运营与安全" },
  { id: "rules", label: "规则与发布" },
] as const;

type AdminTab = (typeof ADMIN_TABS)[number]["id"];

function StatusCard({
  label,
  value,
  detail,
  tone,
  className = "",
  onClick,
  expanded,
  controls,
}: {
  label: string;
  value: string | number;
  detail: string;
  tone: "emerald" | "amber" | "cyan" | "violet";
  className?: string;
  onClick?: () => void;
  expanded?: boolean;
  controls?: string;
}) {
  const toneClasses = {
    emerald: "border-outline bg-surface text-success",
    amber: "border-outline bg-surface text-warning",
    cyan: "border-outline bg-surface text-primary",
    violet: "border-outline bg-surface text-on-surface",
  }[tone];

  const interactiveClasses = expanded
    ? "border-primary bg-primary-tint shadow-sm ring-2 ring-primary"
    : "hover:-translate-y-0.5 hover:border-primary";

  const content = (
    <>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className="min-w-0 text-xs font-bold tracking-[0.12em] text-on-surface-muted">{label}</p>
        {onClick && (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-black leading-none ${expanded ? "border-primary bg-primary text-on-primary" : "border-outline bg-surface-subtle text-on-surface-muted"}`}
            aria-hidden="true"
          >
            {expanded ? "已展开" : "点击查看"}
            <span className="text-sm leading-none">{expanded ? "▲" : "▼"}</span>
          </span>
        )}
      </div>
      <p className="mt-3 truncate font-display text-2xl font-black tabular-nums text-on-surface">{value}</p>
      <p className="mt-1 text-left text-xs">{detail}</p>
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-expanded={expanded}
        aria-controls={controls}
        data-selected={expanded ? "true" : "false"}
        className={`min-h-28 min-w-0 rounded-[12px] border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${toneClasses} ${interactiveClasses} ${className}`}
      >
        {content}
      </button>
    );
  }
  return <article className={`min-w-0 rounded-[12px] border p-4 ${toneClasses} ${className}`}>{content}</article>;
}

type InteractiveChartPoint = {
  key: string;
  label: string;
  value: number;
  x: number;
  y: number;
};

function InteractiveLinePoints({
  points,
  width,
  height,
  unit,
  valueLabel,
  dotFill,
  dotStroke,
  accent,
}: {
  points: InteractiveChartPoint[];
  width: number;
  height: number;
  unit: string;
  valueLabel: string;
  dotFill: string;
  dotStroke: string;
  accent: string;
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const activeKey = hoveredKey ?? focusedKey ?? selectedKey;
  const activePoint = points.find((point) => point.key === activeKey) ?? null;
  const tooltipWidth = 168;
  const tooltipHeight = 58;
  const tooltipPosition = activePoint
    ? positionLineChartTooltip(activePoint.x, activePoint.y, width, height, tooltipWidth, tooltipHeight)
    : { x: 0, y: 0 };

  return (
    <>
      {points.map((point) => {
        const active = point.key === activeKey;
        const toggleSelected = () => setSelectedKey((current) => current === point.key ? null : point.key);
        return (
          <g
            key={point.key}
            role="button"
            tabIndex={0}
            focusable="true"
            aria-label={`日期：${point.label}，${valueLabel}：${point.value} ${unit}`}
            data-line-point={point.key}
            className="cursor-pointer outline-none"
            onPointerEnter={() => setHoveredKey(point.key)}
            onPointerLeave={() => setHoveredKey(null)}
            onFocus={() => setFocusedKey(point.key)}
            onBlur={() => setFocusedKey(null)}
            onClick={toggleSelected}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                toggleSelected();
              } else if (event.key === "Escape") {
                setSelectedKey(null);
                event.currentTarget.blur();
              }
            }}
          >
            <circle cx={point.x} cy={point.y} r="16" fill="transparent" stroke="transparent" pointerEvents="all" />
            {active && <circle cx={point.x} cy={point.y} r="10" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.5" pointerEvents="none" />}
            <circle cx={point.x} cy={point.y} r={active ? 6 : 5} fill={dotFill} stroke={dotStroke} strokeWidth="2" pointerEvents="none" />
          </g>
        );
      })}
      {activePoint && (
        <g data-line-tooltip={activePoint.key} pointerEvents="none" aria-hidden="true">
          <line x1={activePoint.x} x2={activePoint.x} y1="24" y2={height - 24} stroke={accent} strokeWidth="1" strokeDasharray="4 4" opacity="0.45" />
          <rect x={tooltipPosition.x} y={tooltipPosition.y} width={tooltipWidth} height={tooltipHeight} rx="10" fill="var(--color-surface, #ffffff)" fillOpacity="0.97" stroke={accent} strokeWidth="1.5" />
          <text x={tooltipPosition.x + 12} y={tooltipPosition.y + 21} fill="var(--color-on-surface-muted, #52525b)" fontSize="12">日期：{activePoint.label}</text>
          <text x={tooltipPosition.x + 12} y={tooltipPosition.y + 44} fill="var(--color-on-surface, #18181b)" fontSize="17" fontWeight="800">{valueLabel}：{activePoint.value} {unit}</text>
        </g>
      )}
    </>
  );
}

function MatchChart({ points }: { points: DailyMatchCountPoint[] }) {
  const chart = useMemo(() => {
    const width = 720;
    const height = 220;
    const paddingX = 32;
    const paddingY = 24;
    const displayMax = Math.max(0, ...points.map((point) => point.count));
    const maxCount = Math.max(1, displayMax);
    const step = points.length > 1 ? (width - paddingX * 2) / (points.length - 1) : 0;
    const coordinates = points.map((point, index) => ({
      ...point,
      x: paddingX + step * index,
      y: height - paddingY - (point.count / maxCount) * (height - paddingY * 2),
    }));
    return {
      width,
      height,
      displayMax,
      coordinates,
      line: coordinates.map((point) => `${point.x},${point.y}`).join(" "),
      area: coordinates.length
        ? `${paddingX},${height - paddingY} ${coordinates.map((point) => `${point.x},${point.y}`).join(" ")} ${width - paddingX},${height - paddingY}`
        : "",
    };
  }, [points]);

  if (!points.length) {
    return <div className="flex min-h-48 items-center justify-center text-body-sm text-on-surface-muted">场次数据正在初始化</div>;
  }

  return (
    <div>
      <svg viewBox={`0 0 ${chart.width} ${chart.height}`} className="h-auto min-h-48 w-full overflow-visible" role="img" aria-label={`每日完成场次折线图，最高 ${chart.displayMax} 场`}>
        {[0, 0.5, 1].map((ratio) => {
          const y = 24 + ratio * 172;
          return <line key={ratio} x1="32" x2="688" y1={y} y2={y} stroke="var(--color-outline, #d4d4dc)" strokeWidth="1" />;
        })}
        <polygon points={chart.area} fill="color-mix(in srgb, var(--color-primary, #563879) 14%, transparent)" />
        <polyline points={chart.line} fill="none" stroke="var(--color-primary, #563879)" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
        <InteractiveLinePoints
          points={chart.coordinates.map((point) => ({ key: point.date, label: point.date, value: point.count, x: point.x, y: point.y }))}
          width={chart.width}
          height={chart.height}
          unit="场"
          valueLabel="场次"
          dotFill="var(--color-primary, #563879)"
          dotStroke="var(--color-surface, #ffffff)"
          accent="var(--color-primary, #563879)"
        />
      </svg>
      <div className="mt-2 flex justify-between font-mono text-[11px] tabular-nums text-on-surface-muted">
        <span>{points[0]?.date.slice(5)}</span>
        <span>最高 {chart.displayMax} 场</span>
        <span>{points.at(-1)?.date.slice(5)}</span>
      </div>
      <table className="sr-only">
        <caption>每日完成场次</caption>
        <thead><tr><th>日期</th><th>完成场次</th></tr></thead>
        <tbody>{points.map((point) => <tr key={point.date}><td>{point.date}</td><td>{point.count}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  return `${(bytes / 1024 ** 3).toFixed(bytes >= 100 * 1024 ** 3 ? 0 : 1)} GB`;
}

function formatTimestamp(timestamp?: number | null) {
  if (!timestamp) return "等待首次采样";
  return new Date(timestamp).toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function PlayerCountChart({
  points,
  chartName,
  emptyMessage,
}: {
  points: OnlinePlayerPeakPoint[];
  chartName: "峰值在线玩家" | "日活玩家";
  emptyMessage: string;
}) {
  const chart = useMemo(() => {
    const width = 720;
    const height = 220;
    const paddingX = 32;
    const paddingY = 24;
    const displayMax = Math.max(0, ...points.map((point) => point.peak));
    const maxPeak = Math.max(1, displayMax);
    const step = points.length > 1 ? (width - paddingX * 2) / (points.length - 1) : 0;
    const coordinates = points.map((point, index) => ({
      ...point,
      x: paddingX + step * index,
      y: height - paddingY - (point.peak / maxPeak) * (height - paddingY * 2),
    }));
    return {
      width,
      height,
      maxPeak,
      displayMax,
      coordinates,
      line: coordinates.map((point) => `${point.x},${point.y}`).join(" "),
      area: coordinates.length
        ? `${paddingX},${height - paddingY} ${coordinates.map((point) => `${point.x},${point.y}`).join(" ")} ${width - paddingX},${height - paddingY}`
        : "",
    };
  }, [points]);

  if (!points.length) {
    return <div className="flex min-h-48 items-center justify-center px-4 text-center text-body-sm text-on-surface-muted">{emptyMessage}</div>;
  }

  return (
    <div>
      <svg
        viewBox={`0 0 ${chart.width} ${chart.height}`}
        className="h-auto min-h-48 w-full overflow-visible"
        role="img"
        aria-label={`${chartName}折线图，最高 ${chart.displayMax} 人`}
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = 24 + ratio * 172;
          return <line key={ratio} x1="32" x2="688" y1={y} y2={y} stroke="var(--color-outline, #d4d4dc)" strokeWidth="1" />;
        })}
        <polygon points={chart.area} fill="color-mix(in srgb, var(--color-tcg-blue, #1565c0) 12%, transparent)" />
        <polyline points={chart.line} fill="none" stroke="var(--color-tcg-blue, #1565c0)" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
        <InteractiveLinePoints
          points={chart.coordinates.map((point) => ({ key: point.date, label: point.date, value: point.peak, x: point.x, y: point.y }))}
          width={chart.width}
          height={chart.height}
          unit="人"
          valueLabel="人数"
          dotFill="var(--color-tcg-blue, #1565c0)"
          dotStroke="var(--color-surface, #ffffff)"
          accent="var(--color-tcg-blue, #1565c0)"
        />
      </svg>
      <div className="mt-2 flex justify-between font-mono text-[11px] tabular-nums text-on-surface-muted">
        <span>{points[0]?.date.slice(5)}</span>
        <span>最高 {chart.displayMax} 人</span>
        <span>{points.at(-1)?.date.slice(5)}</span>
      </div>
      <table className="sr-only">
        <caption>{chartName}</caption>
        <thead><tr><th>日期</th><th>人数</th></tr></thead>
        <tbody>{points.map((point) => <tr key={point.date}><td>{point.date}</td><td>{point.peak}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function DailyActiveChart({ points }: { points: DailyActivePlayerPoint[] }) {
  return (
    <PlayerCountChart
      points={points.map((point) => ({ date: point.date, peak: point.count }))}
      chartName="日活玩家"
      emptyMessage="正式服日活统计尚未启用"
    />
  );
}

const deploymentLabels: Record<AdminDeploymentStatus["state"], string> = {
  idle: "待命",
  queued: "已排队",
  running: "发布中",
  success: "已完成",
  failed: "失败",
  unavailable: "未配置",
};

function shortCommit(commit?: string | null) {
  return commit ? commit.slice(0, 12) : "—";
}

export default function AdminPanel({ onOpenPlayers, onReturnToLobby, onOpenTournaments, layoutVerification = false }: AdminPanelProps) {
  const account = useNetStore((state) => state.account);
  const playerName = useNetStore((state) => state.playerName);
  const connState = useNetStore((state) => state.connState);
  const maintenance = useNetStore((state) => state.maintenance);
  const adminOperations = useNetStore((state) => state.adminOperations);
  const adminHexCatalog = useNetStore((state) => state.adminHexCatalog);
  const operationsWorkbench = useNetStore((state) => state.operationsWorkbench);
  const adminApproval = useNetStore((state) => state.operationsWorkbench.approval);
  const adminPlayerSearchResults = useNetStore((state) => state.adminPlayerSearchResults);
  const adminTemporaryPassword = useNetStore((state) => state.adminTemporaryPassword);
  const [announcement, setAnnouncement] = useState("");
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [lastRefreshAt, setLastRefreshAt] = useState<Date | null>(null);
  const [expandedTrend, setExpandedTrend] = useState<ExpandedTrend>(null);
  const [peakRange, setPeakRange] = useState<7 | 30>(7);
  const [dailyActiveRange, setDailyActiveRange] = useState<7 | 30>(7);
  const [matchRange, setMatchRange] = useState<7 | 30>(7);
  const [playerQuery, setPlayerQuery] = useState("");
  const [playerSearchBy, setPlayerSearchBy] = useState<"player" | "qq">("player");
  const [selectedPlayerAccount, setSelectedPlayerAccount] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [qqBindingValue, setQqBindingValue] = useState("");
  const qqMutationRequestRef = useRef<{ fingerprint: string; requestId: string } | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const connected = connState === "connected";
  const authoritativeOnlineCount = adminOperations.onlineCount ?? "—";
  const todayPeak = adminOperations.peaks7.at(-1)?.peak ?? "—";
  const todayDailyActive = adminOperations.dailyActive7.at(-1)?.count ?? "—";
  const todayMatches = adminOperations.matches7.at(-1)?.count ?? "—";
  const openCaseCount = operationsWorkbench.cases.filter((item) =>
    item.status !== "resolved" && item.status !== "rejected" && item.status !== "closed",
  ).length;
  const pendingReleaseCount = [adminOperations.test, adminOperations.production].filter((status) =>
    status.state === "queued" || status.state === "running",
  ).length;
  const storage = adminOperations.storage;
  const usedStoragePercent = storage?.totalBytes
    ? Math.max(0, Math.min(100, ((storage.totalBytes - storage.availableBytes) / storage.totalBytes) * 100))
    : null;
  const selectedPlayer = adminPlayerSearchResults.find((player) => player.account === selectedPlayerAccount) ?? null;

  const toggleTrend = (trend: Exclude<ExpandedTrend, null>) => {
    setActiveTab("overview");
    setExpandedTrend((current) => current === trend ? null : trend);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % ADMIN_TABS.length;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + ADMIN_TABS.length) % ADMIN_TABS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = ADMIN_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    setActiveTab(ADMIN_TABS[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  useEffect(() => {
    if (!connected || !maintenance.canManage) return;
    HomeRequest.requestMaintenanceState();
    HomeRequest.requestRulesetState();
    HomeRequest.requestAdminOperations();
    setLastRefreshAt(new Date());
  }, [connected, maintenance.canManage]);

  useEffect(() => {
    if (!connected || !maintenance.canManage) return;
    const timer = window.setInterval(() => HomeRequest.requestAdminOperations(), 5_000);
    return () => window.clearInterval(timer);
  }, [connected, maintenance.canManage]);

  useEffect(() => {
    if (!selectedPlayer) return;
    setQqBindingValue(selectedPlayer.qq ?? "");
    qqMutationRequestRef.current = null;
  }, [selectedPlayer?.account, selectedPlayer?.bindingRevision]);

  if (!maintenance.canManage) {
    return (
      <section className="flex h-full items-center justify-center overflow-y-auto p-4" data-testid="admin-panel-denied">
        <div className="w-full max-w-lg rounded-md border border-outline bg-surface px-5 py-12 text-center shadow-sm">
          <p className="font-mono text-mono-sm uppercase tracking-widest text-error">ACCESS RESTRICTED</p>
          <h1 className="mt-2 font-display text-headline-lg text-on-surface">当前账号没有管理权限</h1>
          <p className="mt-3 text-body-md text-on-surface-muted">管理员权限由服务器校验。请确认已使用授权账号登录，并等待连接恢复。</p>
          <button
            type="button"
            onClick={onReturnToLobby}
            className={BTN_SECONDARY + " mt-6 min-h-11"}
          >
            返回大厅
          </button>
        </div>
      </section>
    );
  }

  const refreshDashboard = () => {
    if (!connected) {
      showMessage("服务器未连接，暂时无法刷新管理状态", "error");
      return;
    }
    HomeRequest.requestMaintenanceState();
    HomeRequest.requestRulesetState();
    HomeRequest.requestAdminOperations();
    setLastRefreshAt(new Date());
  };

  const deployLatest = (environment: AdminDeploymentEnvironment) => {
    const production = environment === "production";
    const operation = production ? "deploy_production" : "deploy_test";
    const approvalReady = adminApproval?.operation === operation
      && adminApproval.target === environment
      && adminApproval.expiresAt > Date.now();
    if (!approvalReady) {
      const confirmed = window.confirm(production
        ? "这是正式服高风险操作。确认申请一次性发布凭证？申请后必须再次核对目标并点击执行，现阶段不会发布。"
        : "确认申请测试服部署的一次性凭证？申请后必须再次点击执行，现阶段不会重启服务。");
      if (!confirmed) return;
      if (!HomeRequest.requestAdminApproval(operation, environment)) showMessage("服务器未连接，无法申请发布凭证", "error");
      return;
    }
    const confirmed = window.confirm(production
      ? "二次确认：立即将远端 main 最新版本发布到正式服？系统仍会检查测试服验证、日志归档与进行中房间。该凭证执行后失效。"
      : "二次确认：立即将远端 main 最新版本部署到测试服？测试服会短暂重启，该凭证执行后失效。");
    if (!confirmed) return;
    if (!HomeRequest.deployLatest(environment, adminApproval)) {
      showMessage("服务器未连接，无法提交发布任务", "error");
      return;
    }
    useNetStore.getState().setAdminApproval(null);
  };

  const sendAnnouncement = () => {
    const content = announcement.trim();
    if (!content) {
      showMessage("请输入公告内容", "error");
      return;
    }
    if (!HomeRequest.sendGlobalAnnouncement(content)) {
      showMessage("服务器未连接，请稍后再试", "error");
    }
  };

  const searchPlayers = () => {
    let query = playerQuery.trim();
    if (!query) {
      showMessage(playerSearchBy === "qq" ? "请输入 QQ 号" : "请输入玩家账号或昵称", "error");
      return;
    }
    if (playerSearchBy === "qq") {
      try { query = normalizeQq(query); }
      catch (validationError) {
        showMessage(validationError instanceof Error ? validationError.message : "QQ 格式无效", "error");
        return;
      }
    }
    setSelectedPlayerAccount(null);
    setRenameValue("");
    setQqBindingValue("");
    qqMutationRequestRef.current = null;
    useNetStore.getState().setAdminPlayerSearchResults([]);
    HomeRequest.searchAdminPlayers(query, playerSearchBy);
  };

  const selectPlayer = (target: (typeof adminPlayerSearchResults)[number]) => {
    setSelectedPlayerAccount(target.account);
    setRenameValue(target.displayName);
    setQqBindingValue(target.qq ?? "");
    qqMutationRequestRef.current = null;
    useNetStore.getState().setAdminTemporaryPassword(null);
  };

  const qqMutationRequestId = (fingerprint: string) => {
    if (qqMutationRequestRef.current?.fingerprint === fingerprint) {
      return qqMutationRequestRef.current.requestId;
    }
    const requestId = crypto.randomUUID();
    qqMutationRequestRef.current = { fingerprint, requestId };
    return requestId;
  };

  const setPlayerQq = () => {
    if (!selectedPlayer) return;
    let normalizedQq: string;
    try { normalizedQq = normalizeQq(qqBindingValue); }
    catch (validationError) {
      showMessage(validationError instanceof Error ? validationError.message : "QQ 格式无效", "error");
      return;
    }
    if (normalizedQq === selectedPlayer.qq) {
      showMessage("新 QQ 与当前绑定相同", "error");
      return;
    }
    const revision = selectedPlayer.bindingRevision ?? 0;
    if (!window.confirm(
      `确认将“${selectedPlayer.displayName}”（账号 ${selectedPlayer.account}）绑定到 QQ ${normalizedQq}？旧登录令牌会失效；若玩家正在对局，本局仍可继续。`,
    )) return;
    const requestId = qqMutationRequestId(`set:${selectedPlayer.account}:${revision}:${normalizedQq}`);
    if (!HomeRequest.setAdminPlayerQq(selectedPlayer.account, normalizedQq, revision, requestId)) {
      showMessage("服务器未连接，QQ 绑定没有提交", "error");
    }
  };

  const unbindPlayerQq = () => {
    if (!selectedPlayer?.qqBound) return;
    const revision = selectedPlayer.bindingRevision ?? 0;
    if (!window.confirm(
      `确认解绑“${selectedPlayer.displayName}”（账号 ${selectedPlayer.account}）当前 QQ ${selectedPlayer.qq ?? selectedPlayer.qqMasked ?? ""}？玩家将无法通过这个 QQ 号找回密码。`,
    )) return;
    const requestId = qqMutationRequestId(`unbind:${selectedPlayer.account}:${revision}`);
    if (!HomeRequest.unbindAdminPlayerQq(selectedPlayer.account, revision, requestId)) {
      showMessage("服务器未连接，解绑没有提交", "error");
    }
  };

  const renamePlayer = () => {
    const nextName = renameValue.trim();
    if (!selectedPlayer || !nextName) return;
    if (nextName === selectedPlayer.displayName) {
      showMessage("新昵称与当前昵称相同", "error");
      return;
    }
    if (!window.confirm(`确认将账号“${selectedPlayer.account}”的昵称改为“${nextName}”？`)) return;
    HomeRequest.renameAdminPlayer(selectedPlayer.account, nextName);
  };

  const resetPlayerPassword = () => {
    if (!selectedPlayer) return;
    const approvalReady = adminApproval?.operation === "reset_password"
      && adminApproval.target === selectedPlayer.account
      && adminApproval.expiresAt > Date.now();
    if (!approvalReady) {
      if (!window.confirm(`确认申请账号“${selectedPlayer.account}”密码重置的一次性凭证？此步骤不会修改密码，申请后仍需再次确认。`)) return;
      if (!HomeRequest.requestAdminApproval("reset_password", selectedPlayer.account)) {
        showMessage("服务器未连接，无法申请密码重置凭证", "error");
      }
      return;
    }
    if (!window.confirm(`二次确认：立即重置账号“${selectedPlayer.account}”的密码并注销其全部登录会话？该凭证执行后失效。`)) return;
    if (!HomeRequest.resetAdminPlayerPassword(selectedPlayer.account, adminApproval)) {
      showMessage("服务器未连接，密码重置没有提交", "error");
      return;
    }
    useNetStore.getState().setAdminApproval(null);
  };

  const copyTemporaryPassword = async () => {
    if (!adminTemporaryPassword) return;
    try {
      await navigator.clipboard.writeText(adminTemporaryPassword.password);
      showMessage("临时密码已复制", "info");
    } catch {
      showMessage("复制失败，请手动选择临时密码", "error");
    }
  };

  return (
    <section data-paper-ui className={port.sitePanel + " h-full overflow-y-auto"} data-testid="admin-panel">
      <PageShell width="workbench" className="flex flex-col gap-6 py-6 pb-[max(1.25rem,var(--layout-safe-bottom,env(safe-area-inset-bottom)))]">
        <PageHeader
          eyebrow="ADMINISTRATION · CONSOLE"
          title="管理中心"
          meta={<span className="font-mono text-mono-sm text-on-surface-muted">管理员权限：已授权</span>}
          actions={(
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-mono-sm text-on-surface-muted" aria-live="polite">
                {lastRefreshAt ? `更新于 ${lastRefreshAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "等待同步"}
              </span>
              <button type="button" onClick={refreshDashboard} disabled={!connected} className={BTN_SECONDARY + " min-h-11"}>
                刷新状态
              </button>
            </div>
          )}
        />
        <p className="text-body-sm text-on-surface-muted">
          <PlayerName name={playerName || account} /> · 集中查看服务状态、处理内容审核与发布全服通知。
        </p>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <nav aria-label="管理导航" className="flex max-w-full min-w-0 flex-wrap gap-1 rounded-md border border-outline bg-surface p-2.5 sm:flex-col sm:flex-nowrap lg:sticky lg:top-4 lg:col-span-3">
            {ADMIN_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={selected ? "page" : undefined}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex min-h-11 items-center rounded px-3.5 py-2.5 text-left text-label-md transition-colors ${selected ? "bg-primary text-on-primary" : "text-on-surface hover:bg-surface-subtle"}`}
                >
                  {tab.id === "overview" ? "总览" : tab.label}
                </button>
              );
            })}
          </nav>
          <div className="flex min-w-0 flex-col gap-6 lg:col-span-9">
            <section aria-label="平台概览指标" className="grid grid-cols-2 gap-4 min-[1680px]:grid-cols-4">
              {([
                ["注册玩家", "—"],
                ["今日对局", todayMatches],
                ["活跃赛事", "—"],
                ["待处理队列", connected ? openCaseCount : "—"],
              ] as const).map(([label, value]) => (
                <div key={label} className="flex flex-col gap-1.5 rounded-md border border-outline bg-surface p-5">
                  <span className="text-label-sm text-on-surface-muted">{label}</span>
                  <span className="font-display text-headline-lg tabular-nums text-on-surface">{value}</span>
                </div>
              ))}
            </section>
            <section aria-label="待办工作队列" className="flex flex-col gap-4 rounded-md border border-outline bg-surface p-6">
              <header className="flex items-center justify-between border-b border-outline pb-3">
                <h2 className="text-title-md text-on-surface">待办工作队列</h2>
                <span className="font-mono text-mono-sm text-on-surface-muted">实时队列</span>
              </header>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {([
                  { label: "赛事审核", value: "—", open: () => { if (onOpenTournaments) onOpenTournaments(); else setActiveTab("content"); } },
                  { label: "内容审核", value: "—", open: () => setActiveTab("content") },
                  { label: "举报处理", value: connected ? openCaseCount : "—", open: () => setActiveTab("operations") },
                  { label: "待发布", value: connected ? pendingReleaseCount : "—", open: () => setActiveTab("rules") },
                ] satisfies Array<{ label: string; value: string | number; open: () => void }>).map(({ label, value, open }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={open}
                    className="flex min-h-11 items-center justify-between rounded border border-outline p-3.5 text-left transition-colors hover:border-primary"
                  >
                    <span className="text-label-md text-on-surface">{label}</span>
                    <span className="font-mono text-mono-md tabular-nums text-primary">{value}</span>
                  </button>
                ))}
              </div>
            </section>
            <section aria-label="功能管理入口" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 min-[1680px]:grid-cols-4 min-[2200px]:grid-cols-6">
              {([
                ["卡牌数据", "维护卡牌词条、勘误与图鉴索引", "rules"],
                ["卡集管理", "管理规则包与海克斯品质目录", "rules"],
                ["公告管理", "发布全服滚动公告与维护通知", "content"],
                ["用户管理", "查询账号状态、绑定与密码重置", "operations"],
                ["称号管理", "赛季称号由结算发放，此处核对公告与内容", "content"],
                ["系统设置", "赛制开关、版本发布与服务健康", "rules"],
              ] as const).map(([title, detail, tab]) => (
                <button
                  key={title}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className="flex flex-col justify-between gap-4 rounded-md border border-outline bg-surface p-5 text-left transition-colors hover:border-primary"
                >
                  <span className="font-mono text-mono-sm text-on-surface-muted">—</span>
                  <span>
                    <span className="block text-title-md text-on-surface">{title}</span>
                    <span className="mt-1 block text-body-sm text-on-surface-muted">{detail}</span>
                  </span>
                </button>
              ))}
            </section>

        <div className="grid grid-cols-2 gap-3 @[720px]:grid-cols-3 @[1040px]:grid-cols-4">
          <StatusCard
            label="服务连接"
            value={connected ? "已连接" : "未连接"}
            detail={!connected ? "等待服务器恢复连接" : maintenance.enabled ? "维护模式运行中" : "游戏服务正常开放"}
            tone={connected ? "emerald" : "amber"}
          />
          <StatusCard
            label="峰值在线玩家"
            value={todayPeak}
            detail={expandedTrend === "peak" ? "趋势已展开 · 点击收起" : "点击查看近一周/月峰值在线玩家"}
            tone="cyan"
            onClick={() => toggleTrend("peak")}
            expanded={expandedTrend === "peak"}
            controls="online-peak-panel"
          />
          <StatusCard
            label="日活玩家"
            value={todayDailyActive}
            detail={expandedTrend === "dailyActive" ? "趋势已展开 · 点击收起" : "点击查看近一周/月日活玩家"}
            tone="cyan"
            onClick={() => toggleTrend("dailyActive")}
            expanded={expandedTrend === "dailyActive"}
            controls="daily-active-panel"
          />
          <StatusCard
            label="今日完成场次"
            value={todayMatches}
            detail={expandedTrend === "matches" ? "趋势已展开 · 点击收起" : "点击查看近一周/月场次"}
            tone="violet"
            onClick={() => toggleTrend("matches")}
            expanded={expandedTrend === "matches"}
            controls="daily-match-panel"
          />
          <StatusCard
            label="进行中房间"
            value={maintenance.activeRoomCount}
            detail={maintenance.enabled ? "等待现有对局结束" : "实时对局数量"}
            tone="violet"
          />
          <StatusCard
            label="磁盘可用空间"
            value={storage ? formatBytes(storage.availableBytes) : "—"}
            detail={usedStoragePercent === null ? "等待低频采样" : `已用 ${usedStoragePercent.toFixed(1)}% · ${storage?.refreshIntervalHours ?? 3} 小时缓存`}
            tone={storage?.healthy === false ? "amber" : "emerald"}
            className="col-span-2 @[720px]:col-span-3 @[1040px]:col-span-2"
          />
        </div>

        <nav
          aria-label="管理员功能分类"
          className="sticky top-[var(--layout-safe-top,env(safe-area-inset-top))] z-20 max-w-full overflow-x-auto overscroll-x-contain"
        >
          <PillTabList role="tablist" aria-label="管理员功能分页" className="w-max min-w-full sm:min-w-[32rem]">
            {ADMIN_TABS.map((tab, index) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(element) => { tabRefs.current[index] = element; }}
                  id={`admin-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`admin-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={TAB_BASE + " min-w-28 " + (selected ? TAB_ACTIVE : TAB_IDLE)}
                >
                  {tab.label}
                </button>
              );
            })}
          </PillTabList>
        </nav>

        <div
          id="admin-panel-overview"
          role="tabpanel"
          aria-labelledby="admin-tab-overview"
          hidden={activeTab !== "overview"}
          className={activeTab === "overview" ? "" : "hidden"}
        >
          <section aria-label="管理概览" className="mt-6 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
            <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">OVERVIEW</p>
            <h2 className="mt-1 text-title-md text-on-surface">管理概览</h2>
            <p className="mt-1 text-body-sm text-on-surface-muted">点击上方统计卡可展开趋势；其他管理能力已按内容、运营安全、规则发布三个方向归类。</p>
            <div className="mt-4 grid gap-2 @[620px]:grid-cols-3">
              {ADMIN_TABS.slice(1).map((tab, index) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    tabRefs.current[index + 1]?.focus();
                  }}
                  className="min-h-11 rounded-[8px] border border-outline bg-surface-background px-4 text-left text-label-md text-on-surface transition-colors hover:border-primary hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  前往{tab.label}
                </button>
              ))}
            </div>
          </section>

        {expandedTrend === "peak" && (
          <section id="online-peak-panel" aria-label="峰值在线玩家" className="mt-4 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
            <div className="flex flex-col gap-3 @[520px]:flex-row @[520px]:items-center @[520px]:justify-between">
              <div>
                <p className="font-mono text-mono-sm uppercase tracking-widest text-primary">PLAYER TRAFFIC</p>
                <h2 className="mt-1 text-title-md text-on-surface">峰值在线玩家</h2>
                <p className="mt-1 text-body-sm text-on-surface-muted">按 UTC+8 自然日统计正式服单日最高在线人数；测试服与正式服均展示正式服权威数据，服务端每分钟更新展示缓存。</p>
              </div>
              <PillTabList className="grid grid-cols-2" role="group" aria-label="统计周期">
                {([7, 30] as const).map((range) => (
                  <button
                    key={range}
                    type="button"
                    onClick={() => setPeakRange(range)}
                    aria-pressed={peakRange === range}
                    className={TAB_BASE + " " + (peakRange === range ? TAB_ACTIVE : TAB_IDLE)}
                  >
                    近{range === 7 ? "一周" : "一月"}
                  </button>
                ))}
              </PillTabList>
            </div>
            <div className="mt-4 overflow-x-auto">
              <div className="min-w-[34rem]">
                <PlayerCountChart
                  points={peakRange === 7 ? adminOperations.peaks7 : adminOperations.peaks30}
                  chartName="峰值在线玩家"
                  emptyMessage="正式服峰值统计尚未启用"
                />
              </div>
            </div>
            <p className="mt-2 font-mono text-[11px] tabular-nums text-on-surface-muted">统计缓存更新于 {formatTimestamp(adminOperations.playerTrafficUpdatedAt)}</p>
          </section>
        )}

        {expandedTrend === "dailyActive" && (
          <section id="daily-active-panel" aria-label="日活玩家" className="mt-4 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
            <div className="flex flex-col gap-3 @[520px]:flex-row @[520px]:items-center @[520px]:justify-between">
              <div>
                <p className="font-mono text-mono-sm uppercase tracking-widest text-primary">DAILY ACTIVE PLAYERS</p>
                <h2 className="mt-1 text-title-md text-on-surface">日活玩家</h2>
                <p className="mt-1 text-body-sm text-on-surface-muted">按 UTC+8 自然日统计正式服当天至少成功登录一次的去重玩家；测试服登录不会计入，服务端每分钟更新展示缓存。</p>
              </div>
              <PillTabList className="grid grid-cols-2" role="group" aria-label="日活玩家统计周期">
                {([7, 30] as const).map((range) => (
                  <button
                    key={range}
                    type="button"
                    onClick={() => setDailyActiveRange(range)}
                    aria-pressed={dailyActiveRange === range}
                    className={TAB_BASE + " " + (dailyActiveRange === range ? TAB_ACTIVE : TAB_IDLE)}
                  >
                    近{range === 7 ? "一周" : "一月"}
                  </button>
                ))}
              </PillTabList>
            </div>
            <div className="mt-4 overflow-x-auto">
              <div className="min-w-[34rem]"><DailyActiveChart points={dailyActiveRange === 7 ? adminOperations.dailyActive7 : adminOperations.dailyActive30} /></div>
            </div>
            <p className="mt-2 font-mono text-[11px] tabular-nums text-on-surface-muted">统计缓存更新于 {formatTimestamp(adminOperations.playerTrafficUpdatedAt)}</p>
          </section>
        )}

        {expandedTrend === "matches" && (
          <section id="daily-match-panel" aria-label="每日完成场次" className="mt-4 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
            <div className="flex flex-col gap-3 @[520px]:flex-row @[520px]:items-center @[520px]:justify-between">
              <div>
                <p className="font-mono text-mono-sm uppercase tracking-widest text-primary">MATCH TRAFFIC</p>
                <h2 className="mt-1 text-title-md text-on-surface">每日完成场次</h2>
                <p className="mt-1 text-body-sm text-on-surface-muted">按 UTC+8 自然日统计已完成的真人对局，不包含机器人和同账号测试局；服务端每 10 分钟更新缓存。</p>
              </div>
              <PillTabList className="grid grid-cols-2" role="group" aria-label="场次统计周期">
                {([7, 30] as const).map((range) => (
                  <button key={range} type="button" onClick={() => setMatchRange(range)} aria-pressed={matchRange === range} className={TAB_BASE + " " + (matchRange === range ? TAB_ACTIVE : TAB_IDLE)}>
                    近{range === 7 ? "一周" : "一月"}
                  </button>
                ))}
              </PillTabList>
            </div>
            <div className="mt-4 overflow-x-auto"><div className="min-w-[34rem]"><MatchChart points={matchRange === 7 ? adminOperations.matches7 : adminOperations.matches30} /></div></div>
            <p className="mt-2 font-mono text-[11px] tabular-nums text-on-surface-muted">统计缓存更新于 {formatTimestamp(adminOperations.matchesUpdatedAt)}</p>
          </section>
        )}
        </div>

        <div
          id="admin-panel-content"
          role="tabpanel"
          aria-labelledby="admin-tab-content"
          hidden={activeTab !== "content"}
          className={activeTab === "content" ? "" : "hidden"}
        >
          {onOpenTournaments && <section className="mt-6 rounded-[12px] border border-outline bg-surface p-4 shadow-sm">
            <h2 className="text-title-md text-on-surface">玩家自办赛事</h2>
            <p className="mt-2 text-body-sm leading-6 text-on-surface-muted">审核办赛申请、授权管理人员，查看比赛轮次和逐桌结算。</p>
            <button type="button" onClick={onOpenTournaments} className="mt-3 min-h-11 rounded-[8px] bg-primary px-5 text-label-md text-on-primary shadow-sm transition-colors hover:bg-primary-hover">打开赛事管理</button>
          </section>}

        <div className="mt-6 grid gap-4 @[860px]:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)]">
          <section aria-label="全服公告" className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-mono-sm uppercase tracking-widest text-warning">即时通知</p>
                <h2 className="mt-1 text-title-md text-on-surface">全服滚动公告</h2>
                <p className="mt-1 text-body-sm text-on-surface-muted">发送后立即在所有在线页面顶部展示，内容最多 200 字。</p>
              </div>
              <span className="rounded-full border border-outline bg-surface-subtle px-2.5 py-1 font-mono text-mono-sm tabular-nums text-on-surface-muted">{announcement.length}/200</span>
            </div>
            <textarea
              aria-label="公告内容"
              value={announcement}
              onChange={(event) => setAnnouncement(event.target.value)}
              placeholder="输入要发送给全服玩家的公告"
              maxLength={200}
              rows={4}
              className="mt-4 min-h-28 w-full resize-y rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0"
            />
            <div className="mt-3 flex flex-col gap-2 @[480px]:flex-row @[480px]:items-center @[480px]:justify-between">
              <p className="text-body-sm text-on-surface-muted">发送后保留输入内容，便于继续编辑或重复播报。</p>
              <button
                type="button"
                onClick={sendAnnouncement}
                disabled={!announcement.trim() || !connected}
                className="min-h-11 shrink-0 rounded-[8px] bg-primary px-5 text-label-md text-on-primary shadow-sm transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
              >
                发送全服公告
              </button>
            </div>
          </section>

          <section aria-label="常用管理入口" className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
            <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">快捷入口</p>
            <h2 className="mt-1 text-title-md text-on-surface">内容与玩家</h2>
            <div className="mt-4 grid gap-3">
              <button
                type="button"
                onClick={onOpenPlayers}
                className="flex min-h-14 items-center justify-between gap-3 rounded-[8px] border border-outline bg-surface-background px-4 text-left transition-colors hover:border-primary hover:bg-primary-tint"
              >
                <span>
                  <span className="block text-sm font-black text-on-surface">在线玩家</span>
                  <span className="mt-0.5 block text-body-sm text-on-surface-muted">查看玩家与当前对局状态</span>
                </span>
                <span className="font-mono text-mono-md font-bold tabular-nums text-primary">
                  {typeof authoritativeOnlineCount === "number" ? `${authoritativeOnlineCount} 人` : "暂无数据"}
                </span>
              </button>
            </div>
          </section>
        </div>

        </div>

        <div
          id="admin-panel-operations"
          role="tabpanel"
          aria-labelledby="admin-tab-operations"
          hidden={activeTab !== "operations"}
          className={activeTab === "operations" ? "" : "hidden"}
        >

        <div className="mt-6">
          <OperationsWorkbench previewState={layoutVerification ? operationsWorkbench : undefined} />
        </div>

        <div className="mt-6 grid gap-4 @[900px]:grid-cols-[minmax(16rem,0.65fr)_minmax(0,1.35fr)]">
          <section aria-label="服务器磁盘空间" className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
            <p className="font-mono text-mono-sm uppercase tracking-widest text-success">STORAGE</p>
            <h2 className="mt-1 text-title-md text-on-surface">服务器磁盘空间</h2>
            <p className="mt-1 text-body-sm text-on-surface-muted">容量快照由服务端低频缓存，不跟随页面的 5 秒状态轮询重复读取磁盘。</p>
            {storage ? (
              <div className="mt-5">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-label-sm text-on-surface-muted">可用空间</p>
                    <p className="mt-1 font-display text-2xl font-black tabular-nums text-on-surface">{formatBytes(storage.availableBytes)}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-label-sm ${storage.healthy ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>
                    {storage.healthy ? "空间正常" : "需要关注"}
                  </span>
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-subtle" aria-label={`磁盘已使用 ${usedStoragePercent?.toFixed(1) ?? 0}%`}>
                  <div className={`h-full rounded-full ${storage.healthy ? "bg-success" : "bg-warning"}`} style={{ width: `${usedStoragePercent ?? 0}%` }} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-body-sm">
                  <div className="rounded-[8px] border border-outline bg-surface-background p-3"><dt className="text-on-surface-muted">总容量</dt><dd className="mt-1 font-mono font-bold tabular-nums text-on-surface">{formatBytes(storage.totalBytes)}</dd></div>
                  <div className="rounded-[8px] border border-outline bg-surface-background p-3"><dt className="text-on-surface-muted">已使用</dt><dd className="mt-1 font-mono font-bold tabular-nums text-on-surface">{usedStoragePercent?.toFixed(1) ?? "—"}%</dd></div>
                </dl>
                <p className="mt-3 font-mono text-[11px] tabular-nums leading-5 text-on-surface-muted">采样于 {formatTimestamp(storage.updatedAt)} · 每 {storage.refreshIntervalHours} 小时更新</p>
              </div>
            ) : (
              <div className="mt-5 rounded-[8px] border border-dashed border-outline-strong bg-surface-background/40 px-4 py-8 text-center text-body-sm text-on-surface-muted">等待首次磁盘容量采样</div>
            )}
          </section>

          <section aria-label="玩家账号管理" className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
            <p className="font-mono text-mono-sm uppercase tracking-widest text-primary">PLAYER ADMIN</p>
            <h2 className="mt-1 text-title-md text-on-surface">玩家账号管理</h2>
            <p className="mt-1 text-body-sm text-on-surface-muted">可按账号/昵称模糊查询绑定 QQ，也可用完整 QQ 反查玩家。重名和模糊命中会全部列出，请同时核对账号；改绑、解绑、改名和密码重置均由服务端鉴权并审计。</p>

            <PillTabList className="mt-4 grid w-full grid-cols-2" role="group" aria-label="玩家搜索方式">
              {(["player", "qq"] as const).map((mode) => (
                    <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setPlayerSearchBy(mode);
                    setPlayerQuery("");
                    setSelectedPlayerAccount(null);
                    useNetStore.getState().setAdminPlayerSearchResults([]);
                  }}
                  aria-pressed={playerSearchBy === mode}
                  className={TAB_BASE + " " + (playerSearchBy === mode ? TAB_ACTIVE : TAB_IDLE)}
                >
                  {mode === "player" ? "按账号 / 昵称" : "按 QQ 反查"}
                </button>
              ))}
            </PillTabList>

            <form className="mt-4 flex flex-col gap-2 @[520px]:flex-row" onSubmit={(event) => { event.preventDefault(); searchPlayers(); }}>
              <input
                value={playerQuery}
                onChange={(event) => setPlayerQuery(event.target.value)}
                placeholder={playerSearchBy === "qq" ? "输入完整 QQ 号" : "输入玩家账号或昵称"}
                aria-label={playerSearchBy === "qq" ? "通过 QQ 号反查绑定玩家" : "通过账号或昵称搜索玩家"}
                inputMode={playerSearchBy === "qq" ? "numeric" : "text"}
                autoComplete="off"
                maxLength={playerSearchBy === "qq" ? 12 : 32}
                className="min-h-11 min-w-0 flex-1 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0"
              />
              <button type="submit" disabled={!connected || !playerQuery.trim()} className="min-h-11 rounded-[8px] bg-primary px-5 text-label-md text-on-primary shadow-sm transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted">{playerSearchBy === "qq" ? "反查玩家" : "搜索玩家"}</button>
            </form>

            {adminPlayerSearchResults.length > 0 && (
              <p className="mt-2 text-body-sm leading-5 text-on-surface-muted" role="status">
                共 {adminPlayerSearchResults.length} 条结果{adminPlayerSearchResults.length > 1 ? "；存在重名或模糊命中，请按账号逐一核对。" : "。"}
              </p>
            )}

            <div className="mt-4 grid gap-4 @[680px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1" aria-label="玩家搜索结果">
                {adminPlayerSearchResults.length ? adminPlayerSearchResults.map((player) => (
                  <button
                    key={player.account}
                    type="button"
                    onClick={() => selectPlayer(player)}
                    aria-pressed={selectedPlayerAccount === player.account}
                    className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-[8px] border px-3 text-left transition-colors ${selectedPlayerAccount === player.account ? "border-primary bg-primary-tint" : "border-outline bg-surface-background hover:border-outline-strong"}`}
                  >
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-body-md font-bold text-on-surface"><PlayerName name={player.displayName} /></span>
                        {player.matchKind === "fuzzy" && <span className="shrink-0 rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] font-bold text-on-surface-muted">模糊命中</span>}
                        {player.matchKind === "nickname_exact" && <span className="shrink-0 rounded bg-primary-container px-1.5 py-0.5 text-[10px] font-bold text-on-primary-container">昵称完全匹配</span>}
                      </span>
                      <span className="mt-0.5 block truncate font-mono text-mono-sm text-on-surface-muted">账号 {player.account} · QQ {player.qq ?? "未绑定"}</span>
                    </span>
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${player.online ? "bg-success" : "bg-outline-strong"}`} aria-label={player.online ? "在线" : "离线"} />
                  </button>
                )) : (
                  <div className="flex min-h-28 items-center justify-center rounded-[8px] border border-dashed border-outline-strong bg-surface-background/40 px-4 text-center text-body-sm leading-5 text-on-surface-muted">搜索结果会显示在这里；选择玩家后才会开放账号操作。</div>
                )}
              </div>

              <div className="rounded-[12px] border border-outline bg-surface-background p-4">
                {selectedPlayer ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><p className="text-body-md font-black text-on-surface"><PlayerName name={selectedPlayer.displayName} /></p><p className="mt-1 font-mono text-mono-sm text-on-surface-muted">账号 {selectedPlayer.account}</p></div>
                      <span className={`rounded-full px-2.5 py-1 text-label-sm ${selectedPlayer.online ? "bg-success/10 text-success" : "bg-surface-subtle text-on-surface-muted"}`}>{selectedPlayer.online ? "当前在线" : "当前离线"}</span>
                    </div>
                    <p className="mt-2 font-mono text-[11px] tabular-nums text-on-surface-muted">最近登录 {formatTimestamp(selectedPlayer.lastLoginAt)} · {selectedPlayer.hasPassword ? "已设置密码" : "尚未设置密码"}</p>
                    <p className={`mt-1 text-label-sm ${selectedPlayer.qqBound ? "text-success" : "text-warning"}`}>
                      QQ：{selectedPlayer.qqBound ? (selectedPlayer.qq ?? selectedPlayer.qqMasked ?? "已绑定") : "尚未绑定"} · 绑定版本 {selectedPlayer.bindingRevision ?? 0}
                    </p>
                    <div className="mt-4 rounded-[8px] border border-outline bg-surface p-3">
                      <label htmlFor="admin-player-qq" className="text-label-sm text-on-surface">修改绑定 QQ</label>
                      <div className="mt-2 flex flex-col gap-2 @[520px]:flex-row">
                        <input
                          id="admin-player-qq"
                          value={qqBindingValue}
                          onChange={(event) => setQqBindingValue(event.target.value)}
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={12}
                          placeholder="5–12 位 QQ 号"
                          className="min-h-11 min-w-0 flex-1 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0"
                        />
                        <button type="button" onClick={setPlayerQq} disabled={!qqBindingValue.trim()} className="min-h-11 rounded-[8px] bg-primary px-4 text-label-md text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted">{selectedPlayer.qqBound ? "确认改绑" : "确认绑定"}</button>
                      </div>
                      <button type="button" onClick={unbindPlayerQq} disabled={!selectedPlayer.qqBound} className="mt-2 min-h-11 w-full rounded-[8px] border border-error/40 bg-surface px-4 text-label-md text-error transition-colors hover:border-error hover:bg-error/5 disabled:cursor-not-allowed disabled:border-outline disabled:bg-surface-subtle disabled:text-on-surface-muted">解绑当前 QQ</button>
                      <p className="mt-2 text-[11px] leading-5 text-on-surface-muted">每个 QQ 只能绑定一个账号。更新采用绑定版本校验；页面数据过期时服务端会拒绝覆盖。改绑或解绑会同时注销测试服与正式服旧登录令牌。</p>
                    </div>
                    <div className="mt-4">
                      <label htmlFor="admin-player-name" className="text-label-sm text-on-surface-muted">修改昵称</label>
                      <div className="mt-2 flex flex-col gap-2 @[520px]:flex-row">
                        <input id="admin-player-name" value={renameValue} onChange={(event) => setRenameValue(event.target.value)} maxLength={32} className="min-h-11 min-w-0 flex-1 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0" />
                        <button type="button" onClick={renamePlayer} disabled={!renameValue.trim() || renameValue.trim() === selectedPlayer.displayName} className="min-h-11 rounded-[8px] border border-outline bg-surface px-4 text-label-md text-on-surface transition-colors hover:border-primary hover:bg-primary-tint hover:text-primary disabled:cursor-not-allowed disabled:border-outline disabled:bg-surface-subtle disabled:text-on-surface-muted">确认改名</button>
                      </div>
                      <p className="mt-2 text-[11px] leading-5 text-on-surface-muted">管理员改名不会消耗或恢复玩家自己的一次改名机会。</p>
                    </div>
                    <div className="mt-4 border-t border-outline pt-4">
                      <button
                        type="button"
                        onClick={resetPlayerPassword}
                        disabled={selectedPlayer.account.toLocaleLowerCase() === account.toLocaleLowerCase()}
                        className="min-h-11 w-full rounded-[8px] bg-error px-4 text-label-md text-on-primary transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
                      >
                        {selectedPlayer.account.toLocaleLowerCase() === account.toLocaleLowerCase()
                          ? "不能重置当前账号"
                          : adminApproval?.operation === "reset_password" && adminApproval.target === selectedPlayer.account && adminApproval.expiresAt > Date.now()
                            ? "二次确认并重置密码"
                            : "申请密码重置凭证"}
                      </button>
                      <p className="mt-2 text-[11px] leading-5 text-on-surface-muted">系统生成强随机临时密码，只在本次操作结果中展示；玩家登录后可在个人中心自行修改。</p>
                    </div>
                    {adminTemporaryPassword?.account === selectedPlayer.account && (
                      <div className="mt-4 rounded-[8px] border border-warning/40 bg-warning/5 p-3" aria-live="polite">
                        <p className="text-label-sm text-warning">临时密码（请立即交给玩家）</p>
                        <div className="mt-2 flex flex-col gap-2 @[460px]:flex-row">
                          <code className="min-h-11 min-w-0 flex-1 select-all overflow-x-auto rounded-[6px] border border-outline bg-surface px-3 py-3 font-mono text-body-md text-on-surface">{adminTemporaryPassword.password}</code>
                          <button type="button" onClick={copyTemporaryPassword} className="min-h-11 rounded-[6px] bg-warning px-4 text-label-md text-on-primary transition-colors hover:opacity-90">复制密码</button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex min-h-52 items-center justify-center px-4 text-center text-body-sm leading-6 text-on-surface-muted">请从左侧搜索结果中选择一个玩家。所有写操作都会再次由服务端校验管理员权限。</div>
                )}
              </div>
            </div>
          </section>
        </div>
        </div>

        <div
          id="admin-panel-rules"
          role="tabpanel"
          aria-labelledby="admin-tab-rules"
          hidden={activeTab !== "rules"}
          className={activeTab === "rules" ? "" : "hidden"}
        >

        <div className="mt-6">
          <RulesetControlPanel />
        </div>

        <div className="mt-6">
          <AdminHexCatalogPanel previewState={layoutVerification ? adminHexCatalog : undefined} />
        </div>

        <section aria-label="版本发布" className="mt-6 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[640px]:p-5">
          <div>
            <p className="font-mono text-mono-sm uppercase tracking-widest text-primary">RELEASE CONTROL</p>
            <h2 className="mt-1 text-title-md text-on-surface">版本发布</h2>
            <p className="mt-1 text-body-sm text-on-surface-muted">当前运行版本 <span className="font-mono">{shortCommit(adminOperations.currentCommit)}</span>。任务始终读取远端 main 最新提交，并由服务器安全执行器串行处理。</p>
          </div>
          <div className="mt-4 grid gap-4 @[760px]:grid-cols-2">
            {([adminOperations.test, adminOperations.production] as const).map((status) => {
              const production = status.environment === "production";
              const busy = status.state === "queued" || status.state === "running";
              return (
                <article key={status.environment} className={`rounded-[12px] border p-4 ${production ? "border-error/40 bg-error/5" : "border-outline bg-surface-background"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className={`text-body-md font-black ${production ? "text-error" : "text-primary"}`}>{production ? "正式服" : "测试服"}</p>
                      <p className="mt-1 font-mono text-mono-sm text-on-surface-muted">已部署 {shortCommit(status.deployedCommit)} · {deploymentLabels[status.state]}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-label-sm ${status.state === "failed" ? "bg-error/15 text-error" : busy ? "bg-warning/15 text-warning" : "bg-surface-subtle text-on-surface-muted"}`}>
                      {deploymentLabels[status.state]}
                    </span>
                  </div>
                  <p className="mt-3 min-h-10 text-body-sm text-on-surface-muted" aria-live="polite">{status.message}</p>
                  <button
                    type="button"
                    onClick={() => deployLatest(status.environment)}
                    disabled={!connected || !adminOperations.deploymentAvailable || busy}
                    className={`mt-4 min-h-11 w-full rounded-[8px] px-4 text-label-md transition-colors disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted ${production ? "bg-error text-on-primary hover:opacity-90" : "bg-primary text-on-primary hover:bg-primary-hover"}`}
                  >
                    {busy
                      ? "发布任务处理中"
                      : adminApproval?.operation === (production ? "deploy_production" : "deploy_test")
                        && adminApproval.target === status.environment
                        && adminApproval.expiresAt > Date.now()
                        ? production ? "二次确认并发布正式服" : "二次确认并部署测试服"
                        : production ? "申请正式服发布凭证" : "申请测试服部署凭证"}
                  </button>
                </article>
              );
            })}
          </div>
          <p className="mt-3 text-body-sm text-warning">正式发布会拒绝未在测试服验证、更新日志未归档或仍有进行中房间的版本，不会绕过现有发布门禁。</p>
        </section>
        </div>

        <aside className="rounded-md border border-outline bg-surface-background px-4 py-3 text-body-sm leading-5 text-on-surface-muted">
          权限与操作结果均由服务器再次校验。维护、版本切换与内容审核等操作不会仅依赖网页端判断。
        </aside>
          </div>
        </div>
      </PageShell>
    </section>
  );
}
