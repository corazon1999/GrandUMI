import { create } from "zustand";
import { showMessage } from "@/components/ui/MessageBox";
import { NetManager } from "./NetManager";
import { eventBus } from "./eventBus";
import type { MsgBase } from "@/types/net";
import type { TournamentClock, TournamentResponse } from "@/types/tournament";

export const useTournamentClock = create<{ clock: TournamentClock | null; offset: number }>(() => ({ clock: null, offset: 0 }));
type PendingRequest = {
  resolve: (response: TournamentResponse) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
};

const pending = new Map<string, PendingRequest>();
let registered = false;

function takeRequest(id: string) {
  const request = pending.get(id);
  if (request) {
    pending.delete(id);
    clearTimeout(request.timeout);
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
        else request.reject(new Error(response.logStr || "赛事操作失败，请刷新重试。"));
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

export function clearTournamentClock() { useTournamentClock.setState({ clock: null, offset: 0 }); }

export function requestTournament(action: string, values: Record<string, unknown> = {}): Promise<TournamentResponse> {
  registerTournamentProtocols();
  const requestId = `tournament-${globalThis.crypto.randomUUID()}`;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      takeRequest(requestId)?.reject(new Error("赛事请求超时，请刷新查看是否已经生效。"));
    }, 20_000);
    pending.set(requestId, { resolve, reject, timeout });
    const message = { ...values, proto: "MsgTournament", action, requestId };
    if (!NetManager.send(message)) {
      takeRequest(requestId)?.reject(new Error("网络未连接，请连接后重试。"));
    }
  });
}
