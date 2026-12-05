import type { MsgActionRejected, MsgGameState } from "@/types/net";

type Answer = {
  requestId: string;
  promptId: string;
  showSuccess: boolean;
  rejected: boolean;
};

export class PromptSubmissions {
  private answers = new Map<string, Answer>();
  private latest: Answer | null = null;

  submit(promptId: string, chosen: string[], showSuccess: boolean, createId: () => string) {
    // 顺序影响重排效果，同一组卡以不同顺序提交可以代表不同答案。
    const key = JSON.stringify([promptId, chosen]);
    let answer = this.answers.get(key);
    if (!answer) {
      answer = { requestId: createId(), promptId, showSuccess, rejected: false };
      this.answers.set(key, answer);
    }
    this.latest = answer;
    return answer;
  }

  receive(message: MsgActionRejected | MsgGameState) {
    const answer = Array.from(this.answers.values()).find(item => item.requestId === message.requestId);
    if (!answer) return { success: false, unlock: false };
    const unlock = answer === this.latest;
    if (message.proto === "MsgActionRejected") {
      answer.rejected = true;
      return { success: false, unlock };
    }
    // 去重回包也携带请求编号，仍停在原提示意味着这个答案没有推进结算。
    if (message.pendingPrompt?.promptId === answer.promptId)
      return { success: false, unlock: unlock && message.lastAction === "DuplicateRequest" };
    const success = answer.showSuccess && !(answer.rejected && message.lastAction === "DuplicateRequest");
    answer.showSuccess = false;
    return { success, unlock };
  }

  reset() {
    this.answers.clear();
    this.latest = null;
  }
}
