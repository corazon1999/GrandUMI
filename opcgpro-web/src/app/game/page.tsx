"use client";

import styles from "@/components/home/Campaign.module.css";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import GameBoard from "@/components/game/GameBoard";
import PracticeControls from "@/components/game/PracticeControls";
import ReconnectOverlay from "@/components/game/ReconnectOverlay";
import OpponentDisconnectBanner from "@/components/game/OpponentDisconnectBanner";
import FirstPlayerOverlay from "@/components/game/FirstPlayerOverlay";
import TournamentGameContacts from "@/components/game/TournamentGameContacts";
import LeaderClashOverlay from "@/components/game/LeaderClashOverlay";
import GamePreparationOverlay from "@/components/game/GamePreparationOverlay";
import MulliganOverlay from "@/components/game/MulliganOverlay";
import HexDraftOverlay from "@/components/game/HexDraftOverlay";
import PromptOverlay from "@/components/game/PromptOverlay";
import PromptSuccessFlash from "@/components/game/PromptSuccessFlash";
import BattleDefenseOverlay from "@/components/game/BattleDefenseOverlay";
import GMPanel from "@/components/game/GMPanel";
import FeedbackOverlay from "@/components/game/FeedbackOverlay";
import AttachDonConfirmDialog from "@/components/game/AttachDonConfirmDialog";
import InactivityWarningOverlay from "@/components/game/InactivityWarningOverlay";
import GameOverOverlay from "@/components/game/GameOverOverlay";
import { GameCinematicController } from "@/components/game/GameCinematicLayer";
import { useGameStore } from "@/store/gameStore";
import { useNetStore } from "@/store/netStore";
import { usePlayback } from "@/hooks/usePlayback";
import { useGameInit } from "@/hooks/useGameInit";
import { HomeRequest } from "@/net/HomeProtocol";
import { GameRequest } from "@/net/GameRequest";
import { installAltTabAutoChat, isAltTabAutoChatEligible } from "@/lib/altTabAutoChat";

export default function GamePage() {
  const router = useRouter();
  const [introFinishedFor, setIntroFinishedFor] = useState<string | null>(null);
  const [feedbackOpenRequest, setFeedbackOpenRequest] = useState(0);
  const [isSoloTest, setIsSoloTest] = useState(false);
  // 只订阅页面壳实际使用的字段，避免每份完整牌桌快照都让整个页面树重新渲染。
  const mode = useGameStore((s) => s.mode);
  const isPending = useGameStore((s) => s.isPending);
  const isGameOver = useGameStore((s) => s.isGameOver);
  const practice = useGameStore((s) => s.practice);
  const preparationDeadline = useGameStore((s) => s.openingPreparationDeadlineUtc);
  const roomId = useGameStore((s) => s.roomId);
  const hasSnapshot = useGameStore((s) => Boolean(s.my && s.opponent));
  const connState = useNetStore((s) => s.connState);
  const preparedConnection = useRef<string | null>(null);

  const isObserver = mode === "Observer";
  const isPlayback = mode === "Playback";

  const { ready: gameReady, loadError, retry: retryCardData } = useGameInit();
  const handleLeaderClashComplete = useCallback(() => setIntroFinishedFor(roomId), [roomId]);
  const showIntro = !hasSnapshot || Boolean(preparationDeadline && introFinishedFor !== roomId);

  useEffect(() => {
    if (!isObserver && !isPlayback && !isGameOver && gameReady
        && preparationDeadline && roomId && connState === "connected") {
      const key = `${roomId}:${preparationDeadline}`;
      if (preparedConnection.current !== key && GameRequest.prepared(roomId)) preparedConnection.current = key;
    }
    if (connState !== "connected") preparedConnection.current = null;
  }, [connState, gameReady, isGameOver, isObserver, isPlayback, preparationDeadline, roomId]);

  useEffect(() => {
    setIsSoloTest(sessionStorage.getItem("isBotMatch") === "1");
  }, []);

  const playbackRecord = useMemo(() => {
    if (!isPlayback) return null;
    try {
      const raw = sessionStorage.getItem("grandumi_playback");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [isPlayback]);

  const playback = usePlayback(playbackRecord);

  useEffect(() => {
    if (isPlayback && playback.state === "idle") {
      playback.play();
    }
  }, [isPlayback, playback]);

  useEffect(() => () => {
    GameRequest.cancelPendingAttachDon();
  }, []);

  useEffect(() => installAltTabAutoChat({
    windowTarget: window,
    documentTarget: document,
    canSend: () => isAltTabAutoChatEligible(useGameStore.getState()),
    send: (message) => GameRequest.sendGameChat(message),
  }), []);

  const returnToHome = () => {
    const returnTo = isObserver ? useNetStore.getState().spectateReturnTo : "/home";
    if (practice) GameRequest.practiceControl("leave");
    else GameRequest.leaveGameChat();
    if (isObserver) HomeRequest.leaveSpectate();
    useGameStore.getState().resetGame();
    useGameStore.getState().setMode("Player");
    useNetStore.getState().setMatchState("idle");
    useNetStore.getState().setOpponentName("");
    router.push(returnTo);
  };

  return (
    <TournamentGameContacts><div className={styles.boardRoot + " relative h-full w-full overflow-hidden text-white select-none"}>
      {!isObserver && !isPlayback && <ReconnectOverlay />}
      {!isObserver && !isPlayback && !practice && <OpponentDisconnectBanner />}
      {practice && <PracticeControls practice={practice} disabled={isPending || connState !== "connected"} onExit={returnToHome} />}
      {!isObserver && !isPlayback && (
        <>
          {showIntro && !isGameOver && <LeaderClashOverlay key={roomId} ready={gameReady} onComplete={handleLeaderClashComplete} />}
          {hasSnapshot && !preparationDeadline && !isGameOver && <FirstPlayerOverlay />}
        </>
      )}
      {!isObserver && !isPlayback && !preparationDeadline && <MulliganOverlay />}
      {!isObserver && !isPlayback && <HexDraftOverlay />}
      {!isObserver && !isPlayback && <PromptOverlay />}
      {!isObserver && !isPlayback && <PromptSuccessFlash />}
      {!isObserver && !isPlayback && <BattleDefenseOverlay />}
      {isSoloTest && !isObserver && !isPlayback && <GMPanel />}
      {!isPlayback && (
        <FeedbackOverlay
          context="game"
          openRequest={feedbackOpenRequest}
          showTrigger={false}
        />
      )}
      {!isObserver && !isPlayback && <AttachDonConfirmDialog />}
      {!isObserver && !isPlayback && <InactivityWarningOverlay />}

      {isObserver && (
        <div
          data-observer-controls
          className="absolute z-[90] flex items-center gap-2"
          style={{
            left: "calc(1rem + var(--layout-safe-left, env(safe-area-inset-left)))",
            top: "calc(1rem + var(--layout-safe-top, env(safe-area-inset-top)))",
          }}
        >
          <div className="rounded-full bg-purple-600/80 px-3 py-1 text-xs text-white">
            观战模式
          </div>
          {!isGameOver && (
            <button
              onClick={returnToHome}
              className="min-h-12 rounded-lg border border-white/20 bg-gray-950/80 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-gray-800"
            >
              退出观战
            </button>
          )}
        </div>
      )}

      {isPlayback && (
        <div className="absolute left-4 top-4 z-20 rounded-full bg-green-600/80 px-3 py-1 text-xs text-white">
          回放模式
        </div>
      )}

      {!isObserver && !isPlayback && (
        <AnimatePresence>
          {isPending && (
            <motion.div
              className="fixed inset-0 z-30 flex cursor-wait items-center justify-center bg-black/30 pointer-events-auto"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <div className="h-8 w-8 animate-spin rounded-full border-3 border-white/40 border-t-white" />
            </motion.div>
          )}
        </AnimatePresence>
      )}

      <GameCinematicController />
      {!isObserver && !isPlayback && !isGameOver && (
        <>
          {preparationDeadline && loadError && (
            <GamePreparationOverlay error={loadError} onRetry={retryCardData} />
          )}
          {gameReady && !showIntro && preparationDeadline && (
            <GamePreparationOverlay />
          )}
          {!preparationDeadline && loadError && (
            <button type="button" onClick={retryCardData} className="absolute right-2 top-2 z-[160] rounded-lg bg-slate-900 px-3 py-2 text-sm">
              卡牌资料加载失败，点击重试
            </button>
          )}
        </>
      )}
      <GameOverOverlay isObserver={isObserver} onReturnToHome={returnToHome} />

      <GameBoard
        isObserver={isObserver}
        isPlayback={isPlayback}
        onOpenFeedback={
          !isPlayback
            ? () => setFeedbackOpenRequest((request) => request + 1)
            : undefined
        }
      />
    </div></TournamentGameContacts>
  );
}
