"use client";

import { useEffect, useState } from "react";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import { showMessage } from "@/components/ui/MessageBox";

export default function RulesetControlPanel() {
  const connState = useNetStore((state) => state.connState);
  const rulesets = useNetStore((state) => state.rulesets);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (connState === "connected") HomeRequest.requestRulesetState();
  }, [connState]);

  const refresh = () => {
    if (!HomeRequest.requestRulesetState()) {
      showMessage("服务器未连接，无法刷新规则包", "error");
    }
  };

  const activate = (rulesetId: string) => {
    setPending(true);
    setConfirmingId(null);
    if (!HomeRequest.activateRuleset(rulesetId)) {
      setPending(false);
      showMessage("服务器未连接，规则版本没有改变", "error");
      return;
    }
    window.setTimeout(() => setPending(false), 1_500);
  };

  return (
    <section
      aria-label="卡效热更新"
      className="rounded-md border border-outline bg-surface p-3 @[640px]:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-black text-on-surface">卡牌内容热更新与回退</h2>
          <p className="mt-1 break-all text-xs leading-5 text-on-surface-muted">
            当前新对局版本：{rulesets.activeRulesetId || "读取中…"}
          </p>
        </div>
        <button
          type="button"
          disabled={connState !== "connected" || pending}
          onClick={refresh}
          className="min-h-11 shrink-0 rounded-md border border-outline bg-surface px-4 text-sm font-bold text-on-surface hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50"
        >
          刷新规则包
        </button>
      </div>

      <div className="mt-3 grid gap-2">
        {rulesets.availableRulesets.map((ruleset) => {
          const roomCount = Math.max(0, rulesets.activeRoomCounts[ruleset.id] ?? 0);
          const confirming = confirmingId === ruleset.id;
          return (
            <article
              key={ruleset.id}
              className={`rounded-md border p-3 ${ruleset.active ? "border-primary bg-primary-tint" : "border-outline bg-surface-background"}`}
            >
              <div className="flex flex-col gap-3 @[520px]:flex-row @[520px]:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-all text-sm font-black text-on-surface">{ruleset.id}</p>
                    {ruleset.active && <span className="rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-bold text-emerald-100">新局启用中</span>}
                    {roomCount > 0 && <span className="rounded-full border border-amber-500/25 bg-amber-500/12 px-2 py-0.5 text-[11px] font-bold text-amber-200">进行中 {roomCount} 局</span>}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-on-surface-muted">{ruleset.description || "无版本说明"}</p>
                  {ruleset.changedCards.length > 0 && (
                    <p className="mt-1 break-words text-xs leading-5 text-on-surface-muted">涉及卡牌：{ruleset.changedCards.join("、")}</p>
                  )}
                </div>

                {!ruleset.active && (confirming ? (
                  <div className="grid shrink-0 grid-cols-2 gap-2">
                    <button type="button" onClick={() => setConfirmingId(null)} className="min-h-11 rounded-md border border-outline bg-surface px-3 text-sm font-bold text-on-surface hover:bg-surface-subtle">取消</button>
                    <button type="button" disabled={pending} onClick={() => activate(ruleset.id)} className="min-h-11 rounded-md bg-primary px-3 text-sm font-black text-on-primary hover:bg-primary-hover disabled:opacity-50">确认激活</button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={pending || connState !== "connected"}
                    onClick={() => setConfirmingId(ruleset.id)}
                    className="min-h-11 shrink-0 rounded-md bg-primary px-4 text-sm font-black text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    激活给新对局
                  </button>
                ))}
              </div>
              {confirming && (
                <p className="mt-2 text-xs leading-5 text-warning">
                  激活后只影响新建对局；当前所有进行中对局继续使用各自锁定的旧版本。
                </p>
              )}
            </article>
          );
        })}
      </div>

      {rulesets.availableRulesets.length === 0 && (
        <p className="mt-3 rounded-md border border-dashed border-outline-strong bg-surface-background px-3 py-4 text-center text-xs leading-5 text-on-surface-muted">
          暂未读取到规则版本。将完整规则包放入服务端 Rulesets 目录后点击刷新。
        </p>
      )}
    </section>
  );
}
