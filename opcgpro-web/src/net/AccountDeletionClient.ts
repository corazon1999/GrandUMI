import { eventBus } from "@/net/eventBus";
import { NetManager } from "@/net/NetManager";
import type { MsgBase } from "@/types/net";

export interface MsgAccountDeletion extends MsgBase {
  proto: "MsgAccountDeletion";
  requestId: string;
  action?: "status" | "apply" | "cancel";
  account?: string;
  mode?: "standalone" | "rehearsal" | "disabled";
  revision?: string;
  currentPassword?: string;
  confirmation?: string;
  accepted?: boolean;
  result?: boolean;
  logStr?: string;
  state?: "idle" | "pending" | "cancelled" | "completed" | "invalidated" | "disabled";
  dueAt?: number;
  serverNow?: number;
}

export type DeletionAction = Pick<MsgAccountDeletion, "action" | "mode" | "revision" | "currentPassword" | "confirmation" | "accepted">;

// 仅动作回包与当前请求关联。换号、关闭、断线和超时都不保留订阅，也不自动重发密码。
export function requestAccountDeletion(account: string, fields: DeletionAction, signal: AbortSignal,
  respond: (status: MsgAccountDeletion | null, error: string) => void) {
  if (signal.aborted) return;
  const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const message: MsgAccountDeletion = { ...fields, proto: "MsgAccountDeletion", requestId, account };

  function finish() {
    eventBus.off("message", receive);
    eventBus.off("close", failed);
    signal.removeEventListener("abort", finish);
    window.clearTimeout(timer);
  }
  function receive(msg: MsgBase) {
    if (msg.proto !== "MsgAccountDeletion") return;
    const reply = msg as MsgAccountDeletion;
    if (reply.requestId !== requestId) return;
    finish();
    const valid = (reply.mode === "rehearsal" || reply.mode === "standalone")
      && reply.revision && /^[a-f0-9]{32}$/.test(reply.revision)
      && reply.state && ["idle", "pending", "cancelled", "completed", "invalidated"].includes(reply.state)
      && (reply.state !== "completed" || reply.mode === "rehearsal")
      && (reply.state !== "pending" || (Number.isSafeInteger(reply.dueAt) && Number.isSafeInteger(reply.serverNow)
        && reply.dueAt! > 0 && reply.dueAt! < 8.64e15 && reply.serverNow! > 0));
    respond(valid ? reply : null, reply.result && valid ? "" : reply.logStr || "无法确认申请状态，请刷新重试。");
  }
  function failed() {
    finish();
    respond(null, "未收到服务端确认，请刷新核对申请状态。");
  }
  const timer = window.setTimeout(failed, 10_000);
  signal.addEventListener("abort", finish, { once: true });
  eventBus.on("message", receive);
  eventBus.on("close", failed);
  if (!NetManager.send(message)) failed();
}
