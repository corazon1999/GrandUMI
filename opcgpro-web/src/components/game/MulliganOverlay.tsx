"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useGameStore } from "@/store/gameStore";
import { GameRequest } from "@/net/GameRequest";
import { getGameCard } from "@/data/CardLoader";
import CardItem from "@/components/ui/CardItem";
import { useResponsive } from "@/hooks/useResponsive";
import { showMessage } from "@/components/ui/MessageBox";
import { useServerCountdown } from "@/hooks/useServerCountdown";

const RECOVERY_RETRY_INTERVAL_MS = 2500;
const MAX_RECOVERY_ATTEMPTS = 3;

export default function MulliganOverlay() {
  const my = useGameStore((s) => s.my);
  const opp = useGameStore((s) => s.opponent);
  const firstPlayerChosen = useGameStore((s) => s.firstPlayerChosen);
  const isFirst = useGameStore((s) => s.isFirstPlayer);
  const practiceSeat = useGameStore((s) => s.practice?.seat);
  const isPractice = practiceSeat !== undefined;
  const openingStage = useGameStore((s) => s.openingStage);
  const mulliganBothDone = useGameStore((s) => s.mulliganBothDone);
  const mulliganDeadlineUtc = useGameStore((s) => s.mulliganDeadlineUtc);
  const serverNowUtc = useGameStore((s) => s.serverNowUtc);
  const isPending = useGameStore((s) => s.isPending);
  const isGameOver = useGameStore((s) => s.isGameOver);
  const { cardSize } = useResponsive();
  const [recoveryAttempts, setRecoveryAttempts] = useState(0);
  const opponentRedrawNotified = useRef(false);
  const opponentRedrew = !isPractice && opp?.mulliganDone === true && opp.hasReDraw === false;

  const remainingSeconds = useServerCountdown(
    mulliganDeadlineUtc,
    serverNowUtc,
    Boolean(mulliganDeadlineUtc && !mulliganBothDone),
  );
  const isExpiring = remainingSeconds <= 10;
  const timedOut = Boolean(mulliganDeadlineUtc && remainingSeconds === 0);
  const practicePending = isPractice && openingStage === "Mulligan" && isPending && !mulliganBothDone && !isGameOver;

  useEffect(() => {
    // 单人调度没有超时。仅重取快照，收到权威状态之前保持操作锁，不重复提交换牌。
    if (practicePending) {
      let attempts = 0;
      setRecoveryAttempts(0);
      const timer = window.setInterval(() => {
        if (useGameStore.getState().isPending) {
          GameRequest.refreshStateSnapshot();
          setRecoveryAttempts(++attempts);
        }
        if (attempts >= MAX_RECOVERY_ATTEMPTS) window.clearInterval(timer);
      }, RECOVERY_RETRY_INTERVAL_MS);
      return () => window.clearInterval(timer);
    }
    if (!timedOut || mulliganBothDone || !mulliganDeadlineUtc) {
      setRecoveryAttempts(0);
      return;
    }

    let attempts = 0;
    const requestRecovery = () => {
      attempts += 1;
      setRecoveryAttempts(attempts);
      GameRequest.requestState();
    };

    requestRecovery();
    const timer = window.setInterval(() => {
      if (attempts >= MAX_RECOVERY_ATTEMPTS) {
        window.clearInterval(timer);
        return;
      }
      requestRecovery();
    }, RECOVERY_RETRY_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [timedOut, mulliganBothDone, mulliganDeadlineUtc, practicePending, practiceSeat]);

  useEffect(() => {
    if (!opp?.mulliganDone) {
      opponentRedrawNotified.current = false;
      return;
    }
    if (!opponentRedrew || opponentRedrawNotified.current) return;
    opponentRedrawNotified.current = true;
    showMessage("重要对战信息：对手已调度起始手牌", "warn");
  }, [opp?.mulliganDone, opponentRedrew]);

  if (isGameOver) return null;
  if (!my) return null;
  if (!firstPlayerChosen) return null;
  if (isPractice ? openingStage !== "Mulligan" : !mulliganDeadlineUtc) return null;
  if (mulliganBothDone) return null;

  const myDone = my.mulliganDone;
  const oppDone = opp?.mulliganDone ?? false;
  const choosing = !myDone;

  const submitMulligan = (redraw: boolean) => {
    if (useGameStore.getState().isPending) return;
    GameRequest.mulligan(redraw);
  };

  const handCards = my.handCardNumbers.map((n) => getGameCard(n, my.spriteMap) ?? null);

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-black/80 px-[calc(1rem+var(--layout-safe-left,0px))] py-[calc(1rem+var(--layout-safe-top,0px))] [padding-bottom:calc(1rem+var(--layout-safe-bottom,0px))] [padding-right:calc(1rem+var(--layout-safe-right,0px))] sm:gap-6"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      >
        <div className="text-center">
          <p className="text-white text-lg font-bold mb-1">
            {isPractice ? `${practiceSeat === 0 ? "一号位" : "二号位"} · ${my.name} · ${isFirst ? "先手" : "后手"}` : isFirst ? "你是先手" : "你是后手"}
          </p>
          {mulliganDeadlineUtc && (
            <p className={`mb-2 text-sm font-black tabular-nums ${isExpiring ? "text-rose-300" : "text-amber-200"}`}>
              调度剩余 {remainingSeconds} 秒
            </p>
          )}
          <p className="text-gray-400 text-sm">
            {timedOut && choosing
              ? "时间到，服务器正在自动保留；完成前仍可提交选择"
              : timedOut
                ? "对手选择已超时，正在恢复对局状态…"
                : choosing ? "是否要更换起始手牌？" : oppDone ? "进入对局..." : isPractice ? "请切换到另一方完成调度" : "等待对手选择..."}
          </p>
        </div>

        {opponentRedrew && (
          <motion.div
            role="status"
            className="w-full max-w-md rounded-lg border-2 border-amber-300 bg-amber-950/95 px-4 py-3 text-center text-sm font-black text-amber-100 shadow-[0_0_24px_rgba(251,191,36,.3)]"
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
          >
            重要对战信息：对手已调度起始手牌
          </motion.div>
        )}

        <div data-mulligan-hand className="flex w-full max-w-full items-center justify-start gap-2 overflow-x-auto px-1 pb-2 sm:justify-center sm:px-4">
          {handCards.map((card, i) => (
            <motion.div
              key={`mulligan-${card?.number ?? i}-${i}`}
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: i * 0.08, type: "spring", stiffness: 200 }}
            >
              <CardItem card={card} size={cardSize === "sm" ? "md" : "lg"} />
            </motion.div>
          ))}
        </div>

        {choosing && (
          <motion.div className="flex flex-wrap justify-center gap-4"
            initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.4 }}>
            <button onClick={() => submitMulligan(true)} disabled={isPending}
              className="min-h-12 min-w-28 rounded-lg bg-blue-600 px-8 py-3 text-base font-bold text-white transition-colors hover:bg-blue-500 disabled:cursor-wait disabled:opacity-50">
              更换
            </button>
            <button onClick={() => submitMulligan(false)} disabled={isPending}
              className="min-h-12 min-w-28 rounded-lg bg-orange-500 px-8 py-3 text-base font-bold text-white transition-colors hover:bg-orange-400 disabled:cursor-wait disabled:opacity-50">
              保留
            </button>
          </motion.div>
        )}

        {!choosing && !isPractice && (
          <motion.div className="flex items-center gap-3"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <div className="w-5 h-5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
            <span className="text-gray-300 text-sm">等待对手完成选择...</span>
          </motion.div>
        )}

        {practicePending && recoveryAttempts > 0 && (
          <div role="status" className="flex flex-col items-center gap-2 text-sm text-gray-200">
            正在等待练习牌桌确认，可重新同步当前手牌。
            <button type="button" onClick={() => GameRequest.refreshStateSnapshot()}
              className="min-h-12 rounded-lg border border-white/20 bg-gray-800 px-4 py-2 text-white hover:bg-gray-700">
              重新同步手牌
            </button>
          </div>
        )}
        {timedOut && (
          <motion.div
            className="flex flex-col items-center gap-2 text-center"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          >
            <span className="text-xs text-gray-400">
              已自动同步 {recoveryAttempts} 次；仍未恢复时可手动重试或使用右上角菜单投降。
            </span>
            <button
              type="button"
              onClick={() => GameRequest.requestState()}
              className="rounded-lg border border-white/20 bg-gray-800/90 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-gray-700"
            >
              重新同步
            </button>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
