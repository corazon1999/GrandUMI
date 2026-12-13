"use client";

import { useEffect, useState } from "react";
import type { MsgBase, RankedMode, RankLeaderboardItem } from "@/types/net";
import { useNetStore } from "@/store/netStore";
import { NetManager } from "./NetManager";
import { eventBus } from "./eventBus";

export interface RatingDay { day: string; before: number; after: number; games: number }
export interface RankInsights {
  regions: string[];
  population: { tier: string; count: number }[];
  players: RankLeaderboardItem[];
  generatedAtUtc: string;
}
export interface Privacy { region: string; invisible: boolean; links: string[]; regions: string[] }
export interface FriendCard {
  mine: { stats: boolean; links: boolean };
  stats: { games: number; wins: number; losses: number } | null;
  links: string[];
}

type Queries = {
  ratings: [{ mode: RankedMode }, { days: RatingDay[] }];
  rank: [{ mode: RankedMode; region: string }, RankInsights];
  privacy: [Record<string, never>, Privacy];
  friend: [{ friend: string }, FriendCard];
};
type Operations = Queries & {
  savePrivacy: [Omit<Privacy, "regions">, Privacy];
  saveSharing: [{ friend: string } & FriendCard["mine"], Pick<FriendCard, "mine">];
  addOpponent: [{ roomId: string }, { accepted: boolean }];
};

let sequence = 0;

export function requestInsights<K extends keyof Operations>(
  action: K, payload: Operations[K][0], signal?: AbortSignal,
): Promise<Operations[K][1]> {
  const requestId = `profile-${++sequence}`;
  const account = useNetStore.getState().account;
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      eventBus.off("message", receive);
      eventBus.off("close", disconnected);
      signal?.removeEventListener("abort", disconnected);
    };
    const fail = (message: string) => { finish(); reject(new Error(message)); };
    const disconnected = () => fail("连接已断开，请重试。");
    const receive = (msg: MsgBase) => {
      if (msg.proto !== "MsgProfileInsights") return;
      const response = msg as MsgBase & { requestId: string; result: boolean; data: Operations[K][1]; error?: string };
      if (response.requestId !== requestId) return;
      if (useNetStore.getState().account !== account) return disconnected();
      if (!response.result) return fail(response.error ?? "请求失败，请稍后重试。");
      finish();
      resolve(response.data);
    };
    const timer = setTimeout(() => fail("请求超时，请重试。"), 10000);
    eventBus.on("message", receive);
    eventBus.on("close", disconnected);
    signal?.addEventListener("abort", disconnected);
    const packet = { proto: "MsgProfileInsights", requestId, action, ...payload };
    if (!account || signal?.aborted || !NetManager.send(packet)) disconnected();
  });
}

export function useProfileQuery<K extends keyof Queries>(action: K, payload: Queries[K][0], version = "") {
  const account = useNetStore(s => s.account);
  const connected = useNetStore(s => s.connState === "connected");
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; data?: Queries[K][1]; error?: string }>();
  const encoded = JSON.stringify(payload);
  const key = JSON.stringify([account, action, encoded, version, revision]);
  const retry = () => setRevision(n => n + 1);

  useEffect(() => {
    if (!connected || !account) { setState(undefined); return; }
    const controller = new AbortController();
    const params = JSON.parse(encoded);
    const invalidate = (msg: MsgBase) => {
      if (action === "friend" && msg.proto === "MsgFriendCardChanged"
          && (msg as MsgBase & { account: string }).account === params.friend) retry();
    };
    eventBus.on("message", invalidate);
    requestInsights(action, params, controller.signal).then(
      data => { if (!controller.signal.aborted) setState({ key, data }); },
      error => { if (!controller.signal.aborted) setState({ key, error: error.message }); },
    );
    return () => { controller.abort(); eventBus.off("message", invalidate); };
  }, [account, action, connected, encoded, key]);

  const active = state?.key === key && connected && account ? state : undefined;
  return { data: active?.data, error: !connected ? "等待网络连接…" : active?.error, retry };
}

const displayNames = new Intl.DisplayNames(["zh-CN"], { type: "region" });
export function regionName(code: string) {
  return displayNames.of(code) ?? code;
}
export function sortedRegions(regions: string[]) {
  return [...regions].sort((a, b) => regionName(a).localeCompare(regionName(b), "zh-CN"));
}
