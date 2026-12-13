"use client";

import { useEffect } from "react";
import { NetManager } from "@/net/NetManager";
import { getSavedLoginAccount, registerHomeProtocols } from "@/net/HomeProtocol";
import { registerGameProtocols } from "@/net/GameProtocol";
import { eventBus } from "@/net/eventBus";
import type { ConnectionState } from "@/net/eventBus";
import { useNetStore } from "@/store/netStore";
import { useGameStore } from "@/store/gameStore";
import { getWebSocketEndpoints, refreshWebSocketEndpoints } from "@/net/wsEndpoint";

let protocolsRegistered = false;

/** 只在可重领的真人对局中等待对手时允许因持续卡顿换线。 */
function canSwitchForLatency() {
  const net = useNetStore.getState();
  const game = useGameStore.getState();
  return net.loggedIn && net.spectateState === "idle" && net.roomOperation === "idle"
    && net.matchState !== "submitting" && net.matchState !== "matching"
    && game.snapshotConnectionEpoch === net.connectionEpoch && game.mode === "Player"
    && game.viewerKind === "player" && !!game.roomId && !game.practice && game.matchKind !== "Bot"
    && game.openingStage === "Playing" && !game.currentTurn && !game.isGameOver
    && !game.pendingPrompt && !game.battle && !game.isPending && !game.inactivityWarningActive
    && !game.drawRequestPendingFromOpponent && !game.drawRequestPendingFromMe
    && game.operationClockActive !== "my" && game.inactivityActive !== "my"
    && getSavedLoginAccount() === net.account;
}

/** 仅初始化协议、网络事件监听与首次连接，不订阅 netStore 状态，避免根组件频繁重渲染。 */
export function useNetBootstrap() {
  useEffect(() => {
    let disposed = false;
    if (!protocolsRegistered) {
      registerHomeProtocols();
      registerGameProtocols();
      protocolsRegistered = true;
    }

    // stateChange 事件类型与 eventBus Events 定义中的 ConnectionState 一致
    const onStateChange = (state: ConnectionState) => {
      useNetStore.getState().setConnState(state);
    };
    const onReconnectCountdown = (seconds: number) => {
      useNetStore.getState().setReconnectCountdown(seconds);
    };
    const onBrowserOnline = () => {
      NetManager.handleForegroundResume(getWebSocketEndpoints());
    };
    const onForegroundResume = () => {
      if (document.visibilityState === "visible") {
        NetManager.handleForegroundResume(getWebSocketEndpoints());
      } else NetManager.handleBackground();
    };
    const onPageShow = () => NetManager.handleForegroundResume(getWebSocketEndpoints());

    NetManager.setLatencySwitchGuard(canSwitchForLatency);
    eventBus.on("stateChange", onStateChange);
    eventBus.on("reconnectCountdown", onReconnectCountdown);
    window.addEventListener("online", onBrowserOnline);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onForegroundResume);
    // 迁机或故障切流时，运行时清单才是权威线路。必须先取清单再建立首次连接，
    // 否则硬编码兜底可能先连上仍存活的旧节点，并一直停留在错误的数据源。
    void refreshWebSocketEndpoints().then((endpoints) => {
      if (disposed) return;
      NetManager.connect(endpoints);
    });

    return () => {
      disposed = true;
      NetManager.setLatencySwitchGuard(null);
      eventBus.off("stateChange", onStateChange);
      eventBus.off("reconnectCountdown", onReconnectCountdown);
      window.removeEventListener("online", onBrowserOnline);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onForegroundResume);
    };
  }, []);
}

export function useNet() {
  useNetBootstrap();
  const connState = useNetStore((s) => s.connState);
  const loggedIn = useNetStore((s) => s.loggedIn);
  const error = useNetStore((s) => s.error);

  return {
    connState,
    isConnected: connState === "connected",
    isHandshaking: connState === "handshaking",
    loggedIn,
    error,
  };
}
