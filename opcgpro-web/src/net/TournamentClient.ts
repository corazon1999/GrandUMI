import { create } from "zustand";
import { showMessage } from "@/components/ui/MessageBox";
import { NetManager } from "./NetManager";
import { eventBus } from "./eventBus";
import type { MsgBase } from "@/types/net";
import type { TournamentSeriesResult } from "@/types/tournament";
import type { TournamentClock, TournamentDetail, TournamentParticipantUpdate, TournamentResponse } from "@/types/tournament";

export const useTournamentClock = create<{ clock: TournamentClock | null; offset: number }>(() => ({ clock: null, offset: 0 }));
export const useTournamentSeries = create<{ result: TournamentSeriesResult | null }>(() => ({ result: null }));
export class TournamentAccessDeniedError extends Error {}
type PendingRequest = {
  resolve: (response: TournamentResponse) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
  signal?: AbortSignal;
  cancel: () => void;
};

const pending = new Map<string, PendingRequest>();
let registered = false;

function takeRequest(id: string) {
  const request = pending.get(id);
  if (request) {
    pending.delete(id);
    clearTimeout(request.timeout);
    request.signal?.removeEventListener("abort", request.cancel);
  }
  return request;
}

function rejectPending() {
  for (const id of pending.keys()) {
    takeRequest(id)?.reject(new Error("连接已中断，请刷新赛事查看操作结果。"));
  }
}

export function registerTournamentProtocols() {
  if (registered) return;
  registered = true;
  eventBus.on("message", message => {
    switch (message.proto) {
      case "MsgTournament": {
        const response = message as TournamentResponse;
        const request = takeRequest(response.requestId);
        if (!request) return;
        if (response.result) request.resolve(response);
        else {
          const reason = response.logStr || "赛事操作失败，请刷新重试。";
          request.reject(response.accessDenied ? new TournamentAccessDeniedError(reason) : new Error(reason));
        }
        break;
      }
      case "MsgTournamentSeries": {
        useTournamentSeries.setState({ result: message as TournamentSeriesResult });
        break;
      }
      case "MsgTournamentClock": {
        const clock = message as TournamentClock;
        useTournamentClock.setState({ clock, offset: clock.serverNow - Date.now() });
        break;
      }
      case "MsgTournamentNotice": {
        const notice = message as MsgBase & { logStr?: string };
        if (notice.logStr) showMessage(notice.logStr, "info");
        break;
      }
    }
  });
  eventBus.on("close", rejectPending);
  eventBus.on("sessionReplaced", () => {
    rejectPending();
    clearTournamentClock();
  });
}

export function clearTournamentClock() {
  useTournamentClock.setState({ clock: null, offset: 0 });
  useTournamentSeries.setState({ result: null });
}

export function mergeTournamentRounds(current: TournamentDetail | null, update: TournamentDetail, roundsFrom: number): TournamentDetail | null {
  if (roundsFrom === 0) return update;
  if (current?.id !== update.id || current.rounds.length < roundsFrom) return current;
  return { ...update, rounds: [...current.rounds.slice(0, roundsFrom), ...update.rounds] };
}

export function applyTournamentParticipant(current: TournamentDetail | null, update: TournamentParticipantUpdate): TournamentDetail | null {
  if (!current || current.id !== update.id || current.revision > update.revision) return current;
  const table = update.table;
  const rounds = table ? current.rounds.map(round => round.tables.some(entry => entry.id === table.id)
    ? { ...round, tables: round.tables.map(entry => entry.id === table.id ? table : entry) }
    : round) : current.rounds;
  // 回执只更新自己的状态。详情版本继续代表上一次完整读取。
  return { ...current, mine: update.mine, rounds };
}

export function requestTournament(action: string, values: Record<string, unknown> = {}, signal?: AbortSignal): Promise<TournamentResponse> {
  if (signal?.aborted) return Promise.reject(new Error("赛事读取已取消。"));
  registerTournamentProtocols();
  const requestId = `tournament-${globalThis.crypto.randomUUID()}`;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      takeRequest(requestId)?.reject(new Error("赛事请求超时，请刷新查看是否已经生效。"));
    }, 20_000);
    const cancel = () => takeRequest(requestId)?.reject(new Error("赛事读取已取消。"));
    pending.set(requestId, { resolve, reject, timeout, signal, cancel });
    signal?.addEventListener("abort", cancel, { once: true });
    const message = { ...values, proto: "MsgTournament", action, requestId };
    if (!NetManager.send(message)) {
      takeRequest(requestId)?.reject(new Error("网络未连接，请连接后重试。"));
    }
  });
}
