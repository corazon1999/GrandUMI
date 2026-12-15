"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import RankResultPanel from "@/components/game/RankResultPanel";
import SettlementFriendButton from "./SettlementFriendButton";
import { useGameStore } from "@/store/gameStore";
import { useNetStore } from "@/store/netStore";
import { useTournamentSeries } from "@/net/TournamentClient";
import { matchRecorder } from "@/data/matchRecorder";
import { GameRequest } from "@/net/GameRequest";
import { useRouter } from "next/navigation";

interface Props {
  isObserver: boolean;
  onReturnToHome: () => void;
}

export default function GameOverOverlay({ isObserver, onReturnToHome }: Props) {
  const [hidden, setHidden] = useState(false);
  const isGameOver = useGameStore((state) => state.isGameOver);
  const settlementReady = useGameStore((state) => state.cinematic.settlementReady);
  const isDraw = useGameStore((state) => state.isDraw);
  const winnerIsMe = useGameStore((state) => state.winnerIsMe);
  const gameOverReason = useGameStore((state) => state.gameOverReason);
  const matchKind = useGameStore((state) => state.matchKind);
  const roomId = useGameStore((state) => state.roomId);
  const series = useTournamentSeries((state) => !isObserver && matchKind === "Tournament"
    && state.result?.roomId === roomId ? state.result : null);
  const rankResult = useNetStore((state) => state.lastRankResult);
  const canReview = useGameStore(state=>state.mode==="Player" && !state.practice) &&
    !isObserver && matchKind!=="Tournament" && isGameOver && settlementReady;
  const router = useRouter();
  const [replay, setReplay] = useState<string | null>();
  const [retry, again] = useState(0);
  useEffect(()=>{
    let active = true;
    setReplay(undefined);
    if (canReview) void matchRecorder.settled(roomId).then(id=>{ if (active) setReplay(id); });
    return ()=>{ active=false; };
  },[canReview,roomId,retry]);
  function review() {
    if (!replay || !canReview || useGameStore.getState().roomId!==roomId) return;
    GameRequest.leaveGameChat();
    useNetStore.getState().setMatchState("idle");
    useNetStore.getState().setOpponentName("");
    router.push("/replay/"+encodeURIComponent(replay)+"?review=1");
  }

  useEffect(() => {
    if (!isGameOver) setHidden(false);
  }, [isGameOver]);

  if (!isGameOver || !settlementReady) return null;

  return (
    <>
      <AnimatePresence>
        {!hidden && (
          <motion.div
            className="fixed inset-0 z-40 flex flex-col items-center overflow-y-auto bg-[#1b1429]/90 px-[calc(1rem+var(--layout-safe-left,env(safe-area-inset-left)))] py-[calc(1rem+var(--layout-safe-top,env(safe-area-inset-top)))]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.h1
              className={
                isObserver
                  ? "text-5xl font-black text-purple-300"
                  : isDraw
                    ? "text-5xl font-black text-sky-300"
                    : winnerIsMe
                      ? "text-5xl font-black text-yellow-400"
                      : "text-5xl font-black text-gray-400"
              }
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.2, type: "spring", stiffness: 200 }}
            >
              {matchKind === "Tournament" && gameOverReason?.includes("等待逐桌人工结算") ? "等待赛事结算" : matchKind === "Tournament" && gameOverReason?.includes("双方判负") ? "本桌超时双败" : isObserver ? "对局结束" : isDraw ? "本局平局" : winnerIsMe ? "你胜利了！" : "你战败了"}
            </motion.h1>
            {series && <div role="status" className="mt-4 rounded-xl border border-amber-200/30 bg-amber-950/80 px-6 py-3 text-center text-amber-100">
              <p className="text-base font-bold tabular-nums">第{series.gameNumber}局结束 · 我方 {series.seat === 0 ? series.wins0 : series.wins1} 比 {series.seat === 0 ? series.wins1 : series.wins0} 对手</p>
              <p className="mt-1 text-sm">{series.confirmed ? "本桌比赛已结束" : series.outcome === "draw"
                ? "平局不计胜场，稍后原桌重开并投骰" : "稍后原桌续局，由本局败者选择先后手"}</p>
            </div>}
            {gameOverReason && (
              <motion.p
                className="mt-3 text-lg text-white/70"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
              >
                结束原因：{gameOverReason}
              </motion.p>
            )}
            {!isDraw && (matchKind === "Ranked" || matchKind === "RankedWild") && rankResult && (
              <motion.div
                className="contents"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6 }}
              >
                <RankResultPanel result={rankResult} />
              </motion.div>
            )}
            <motion.div
              className="mt-4 flex flex-wrap items-center justify-center gap-3"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7 }}
            >
              <button
                type="button"
                onClick={() => setHidden(true)}
                className="h-12 min-w-28 rounded-full border border-white/50 bg-gray-800/90 px-5 text-white transition-colors hover:bg-gray-700"
              >
                查看牌桌
              </button>
              {canReview && <button type="button" disabled={replay===undefined}
                onClick={replay ? review : ()=>again(x=>x+1)}
                className="min-h-12 rounded-full bg-amber-200 px-5 font-bold text-slate-950 disabled:opacity-60">
                {replay===undefined?"回放整理中…":replay?"复盘关键决策":"本机暂无回放 · 重查"}
              </button>}
              {!isObserver && matchKind !== "Bot" && <SettlementFriendButton />}
              <button
                type="button"
                onClick={onReturnToHome}
                className="h-12 min-w-28 rounded-full bg-white px-5 font-bold text-violet-950 transition-colors hover:bg-violet-100"
              >
                返回大厅
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {hidden && (
        <button
          type="button"
          onClick={() => setHidden(false)}
          className="fixed z-[95] h-12 min-w-28 rounded-lg border border-violet-300/60 bg-gray-950/90 px-4 text-sm font-bold text-violet-100 shadow-lg backdrop-blur-sm transition-colors hover:bg-gray-800"
          style={{
            right: "calc(1rem + var(--layout-safe-right, env(safe-area-inset-right)))",
            bottom: "calc(1rem + var(--layout-safe-bottom, env(safe-area-inset-bottom)))",
          }}
        >
          查看结算
        </button>
      )}
    </>
  );
}
