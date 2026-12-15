"use client";

import styles from "@/components/home/Campaign.module.css";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import GameBoard from "@/components/game/GameBoard";
import PlaybackControls from "@/components/game/PlaybackControls";
import { useGameStore } from "@/store/gameStore";
import { useGameInit } from "@/hooks/useGameInit";
import { getSnapshots } from "@/data/matchHistoryDB";
import { revealReplayHands } from "@/lib/replayHands";
import Review from "@/components/study/Review";
import { defensePoint } from "@/lib/study";
import { decisionFrame } from "@/lib/replayTactics";
import type { MsgGameState } from "@/types/net";
import type { PlaybackSpeed } from "@/types/playback";
import FeedbackOverlay from "@/components/game/FeedbackOverlay";
import { feedbackReplayId, readCloudReplayLink } from "@/data/cloudReplayLink";
import { GameCinematicController } from "@/components/game/GameCinematicLayer";

// 单帧基准时长（1x），按倍速缩放
const STEP_MS = 900;

/**
 * 回放页（路线二）
 *
 * 从浏览器本地 IndexedDB 读取该局的 MsgGameState 快照流，
 * 逐帧调用 gameStore.syncFromServer 驱动共享的 GameBoard 渲染，
 * 配合 PlaybackControls 做播放/暂停/步进/倍速。
 */
export default function ReplayPage() {
  const params = useParams();
  const router = useRouter();
  const id = typeof params?.id === "string" ? params.id : Array.isArray(params?.id) ? params.id[0] : "";

  const [snapshots, setSnapshots] = useState<MsgGameState[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [raw, setRaw] = useState<MsgGameState[]>([]);
  const [review, setReview] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);

  // 进入回放模式驱动 GameBoard 的只读分支；卸载时复位，避免污染后续真实对局
  useGameInit();

  useEffect(() => {
    // 进入前清空上一局残留状态（含操作日志），再切回放模式
    useGameStore.getState().resetGame();
    useGameStore.getState().setMode("Playback");
    return () => {
      useGameStore.getState().resetGame();
      useGameStore.getState().setMode("Player");
    };
  }, []);

  // 加载快照
  useEffect(() => {
    if (!id) return;
    let alive = true;
    getSnapshots(decodeURIComponent(id))
      .then((s) => {
        if (!alive) return;
        const focus = new URLSearchParams(location.search).get("review")==="1";
        const frames = s ?? [];
        const replaySnapshots = focus ? frames : revealReplayHands(frames);
        const defense = focus ? frames.findIndex(frame=>!!defensePoint(frame)) : -1;
        const start = focus ? Math.max(0,defense>=0?defense:frames.findIndex(decisionFrame)) : 0;
        setReview(focus);
        setRaw(frames);
        setIdx(start);
        setSnapshots(replaySnapshots);
        if (replaySnapshots.length > 0) {
          useGameStore.getState().syncFromServer(replaySnapshots[start]);
          setPlaying(!focus);
        }
      })
      .catch(() => alive && setSnapshots([]));
    return () => {
      alive = false;
    };
  }, [id]);

  const total = snapshots?.length ?? 0;
  const lastIdx = Math.max(0, total - 1);
  const isEnded = total > 0 && idx >= lastIdx;

  // 应用当前帧
  useEffect(() => {
    if (!snapshots || snapshots.length === 0) return;
    const clamped = Math.min(idx, snapshots.length - 1);
    useGameStore.getState().syncFromServer(snapshots[clamped]);
  }, [idx, snapshots]);

  // 自动播放定时器
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!playing || !snapshots || snapshots.length === 0) return;
    if (idx >= snapshots.length - 1) {
      setPlaying(false);
      return;
    }
    timerRef.current = setTimeout(() => setIdx((i) => i + 1), STEP_MS / speed);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [playing, idx, speed, snapshots]);

  const totalTurns = useMemo(() => {
    if (!snapshots || snapshots.length === 0) return 0;
    return snapshots.reduce((m, s) => Math.max(m, s.turnCount ?? 0), 0);
  }, [snapshots]);
  const currentTurn = snapshots?.[Math.min(idx, lastIdx)]?.turnCount ?? 0;
  const cloudReplayId = useMemo(
    () => feedbackReplayId(readCloudReplayLink(decodeURIComponent(id)), snapshots),
    [id, snapshots],
  );

  const handlePlay = () => {
    if (isEnded) {
      setIdx(0);
      setPlaying(true);
    } else {
      setPlaying(true);
    }
  };

  if (!id) {
    return <div className={styles.boardRoot + " flex h-full w-full items-center justify-center"}>无效的回放 ID</div>;
  }
  if (snapshots === null) {
    return <div className={styles.boardRoot + " flex h-full w-full items-center justify-center"}>加载中…</div>;
  }
  if (snapshots.length === 0) {
    return (
      <div className={styles.boardRoot + " flex h-full w-full flex-col items-center justify-center gap-4"}>
        <p>未找到该回放数据（可能已被清理或在其它设备录制）</p>
        <button
          onClick={() => router.push("/home")}
          className="inline-flex min-h-11 items-center rounded-full bg-white px-5 font-bold text-violet-950 hover:bg-violet-100"
        >
          返回大厅
        </button>
      </div>
    );
  }

  return (
    <div className={styles.boardRoot + " relative h-full w-full overflow-hidden text-white select-none"}>
      {raw[0]?.viewerKind==="player" && raw[0]?.matchKind!=="Tournament" && raw.at(-1)?.isGameOver &&
        !new URLSearchParams(location.search).has("shared") &&
        <Review frames={raw} replayId={cloudReplayId} index={idx} initialOpen={review}
          seek={n=>{setPlaying(false);setSnapshots(raw);setIdx(n);}}
          close={()=>{if(!review) setSnapshots(revealReplayHands(raw));}}/>}
      {/* 顶部返回与标识 */}
      <button
        data-replay-exit
        onClick={() => router.push("/home")}
        className="absolute left-[max(1rem,var(--layout-safe-left,env(safe-area-inset-left)))] top-[max(1rem,var(--layout-safe-top,env(safe-area-inset-top)))] z-30 inline-flex min-h-11 items-center rounded-full bg-gray-800/80 px-4 text-sm text-white backdrop-blur-sm transition-colors hover:bg-gray-700"
      >
        ← 返回大厅
      </button>
      <div data-replay-label className="absolute left-1/2 top-[max(1rem,var(--layout-safe-top,env(safe-area-inset-top)))] z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-violet-800/95 px-3 py-1 text-xs text-white">
        回放模式
      </div>

      <GameBoard isObserver={false} isPlayback />
      <GameCinematicController />

      <PlaybackControls
        currentTurn={currentTurn}
        currentStep={idx}
        totalTurns={totalTurns}
        totalSteps={lastIdx}
        isPlaying={playing}
        isEnded={isEnded}
        speed={speed}
        onPlay={handlePlay}
        onPause={() => setPlaying(false)}
        onStepForward={() => setIdx((i) => Math.min(lastIdx, i + 1))}
        onStepBackward={() => setIdx((i) => Math.max(0, i - 1))}
        onSpeedChange={setSpeed}
      />
      <FeedbackOverlay context="game" showTrigger replayId={cloudReplayId} />
    </div>
  );
}
