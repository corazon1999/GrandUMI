import { eventBus } from "./eventBus";
import { NetManager } from "./NetManager";
import type { MsgBase } from "@/types/net";

export type Puzzle = { power: number; attack: number; next: number };
export type Published = Puzzle & { id: string; author: string; answers: number; expires: number };
type Action = { operation: "save"; revision: number } | { operation: "list" } |
  { operation: "withdraw" | "solved"; id: string } | ({ operation: "publish" } & Puzzle);

export function studyRequest<T = void>(action: Action): Promise<T> {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const cleanup = () => {
      clearTimeout(timer);
      eventBus.off("message", receive);
      eventBus.off("close", fail);
      eventBus.off("sessionReplaced", fail);
    };
    function receive(msg: MsgBase) {
      if (msg.proto !== "MsgStudy") return;
      const reply = msg as MsgBase & { requestId: string; error?: string; data: T };
      if (reply.requestId !== requestId) return;
      cleanup();
      if (reply.error) reject(Error(reply.error));
      else resolve(reply.data);
    }
    function fail() { cleanup(); reject(Error("连接中断，请刷新后确认结果")); }
    const timer = setTimeout(fail, 12000);
    eventBus.on("message", receive);
    eventBus.on("close", fail);
    eventBus.on("sessionReplaced", fail);
    const message = { proto: "MsgStudy", requestId, ...action };
    if (!NetManager.send(message)) fail();
  });
}
