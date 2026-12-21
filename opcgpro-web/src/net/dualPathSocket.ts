/** 只实现游戏通信所需的接口。物理线路的开关不会触发第二套登录或对局事件。 */
export interface GameSocket {
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<string>) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  setPlaying?(playing: boolean): void;
  readonly protecting?: boolean;
  readonly paired?: boolean;
  readonly activeUrl?: string;
}

const direct = "wss://direct.grand-umi.com/ws";
const proxy = "wss://grand-umi.com/ws";

export function createGameSocket(url: string, endpoints: readonly string[]): GameSocket {
  // 只向同一游戏集群的两个可信入口发送副本。清单撤掉任一入口即恢复普通连接。
  if (typeof window !== "undefined" && endpoints.length === 2
      && endpoints.includes(direct) && endpoints.includes(proxy) && endpoints.includes(url))
    return new DualPathSocket(url, url === direct ? proxy : direct);
  return new WebSocket(url);
}

type Path = { socket: WebSocket; url: string; lastData: number };

export class DualPathSocket implements GameSocket {
  onopen: GameSocket["onopen"] = null;
  onclose: GameSocket["onclose"] = null;
  onerror: GameSocket["onerror"] = null;
  onmessage: GameSocket["onmessage"] = null;
  private readonly paths: Path[] = [];
  private joining: Path | null = null;
  private negotiated = false;
  private playing = false;
  private closed = false;
  private sent = 0;
  private received = 0;
  private waiting = new Map<number, string>();
  private gapTimer: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;

  constructor(private readonly first: string, private readonly other: string) {
    const path = this.open(first, "pair-v1");
    this.paths.push(path);
    path.socket.onopen = event => this.onopen?.(event);
  }

  get readyState() {
    if (this.closed) return WebSocket.CLOSED;
    return this.paths.some(p => p.socket.readyState === WebSocket.OPEN)
      ? WebSocket.OPEN : this.paths[0].socket.readyState;
  }

  get protecting() { return this.playing && this.negotiated; }
  get paired() { return this.paths.length === 2 && !this.closed; }
  get activeUrl() { return this.paths[0]?.url; }

  setPlaying(playing: boolean) {
    if (this.playing === playing || this.closed) return;
    this.playing = playing;
    if (playing) this.offer();
    else {
      this.clearRetry();
      this.cancelJoin();
      if (this.paths.length > 1) {
        const [a, b] = this.paths;
        // 结算时保留仍在回包的线路，避免刚好把最后一条可用线路关掉。
        this.drop(a.socket.readyState !== WebSocket.OPEN || b.lastData - a.lastData > 8000 ? a : b);
      }
    }
  }

  private open(url: string, mode: string): Path {
    const socket = new WebSocket(url + "?transport=" + mode);
    const path = { socket, url, lastData: Date.now() };
    socket.onmessage = event => this.receive(path, event.data);
    socket.onerror = event => {
      if (!this.closed && this.paths.length === 1 && this.paths[0] === path) this.onerror?.(event);
    };
    socket.onclose = event => {
      if (this.closed) return;
      if (this.joining === path) {
        this.joining = null;
        this.scheduleRepair();
        return;
      }
      if (!this.paths.includes(path)) return;
      if (event.code === 4009 || this.paths.length === 1) {
        this.close();
        this.onclose?.(event);
        return;
      }
      this.drop(path);
    };
    return path;
  }

  private drop(path: Path) {
    this.paths.splice(this.paths.indexOf(path), 1);
    path.socket.close();
    this.scheduleRepair();
  }

  private clearRetry() {
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = null;
  }

  private cancelJoin() {
    const path = this.joining;
    this.joining = null;
    path?.socket.close();
  }

  private scheduleRepair() {
    this.clearRetry();
    if (this.closed || !this.protecting || this.paths.length !== 1) return;
    const delay = Math.min(30_000, 1500 * 2 ** Math.min(5, this.failures++));
    this.retry = setTimeout(() => this.offer(), delay + Math.random() * 500);
  }

  private offer() {
    if (this.closed || !this.protecting || this.paths.length !== 1) return;
    this.clearRetry();
    this.cancelJoin();
    try { this.paths[0].socket.send("@offer"); }
    catch { this.scheduleRepair(); return; }
    this.retry = setTimeout(() => {
      this.cancelJoin();
      this.scheduleRepair();
    }, 12_000);
  }

  private receive(path: Path, frame: string) {
    if (this.closed || typeof frame !== "string") return;
    if (this.joining === path) {
      if (frame !== "@linked" || !this.protecting) return;
      this.clearRetry();
      this.joining = null;
      this.failures = 0;
      path.lastData = Date.now();
      // 不能把加入前的静默期算作两条线路的质量差异。
      this.paths[0].lastData = path.lastData;
      this.paths.push(path);
      return;
    }
    if (!this.paths.includes(path)) return;
    if (frame.startsWith("@ticket ")) {
      if (!this.protecting || this.joining || this.paths.length !== 1 || !/^@ticket [A-F0-9]{64}$/.test(frame)) return;
      try {
        path.lastData = Date.now();
        const join = this.open(path.url === this.first ? this.other : this.first, "join-v1");
        this.joining = join;
        join.socket.onopen = () => {
          join.socket.onopen = null;
          if (this.joining === join) {
            try { join.socket.send(frame.slice(8)); }
            catch { this.cancelJoin(); this.scheduleRepair(); }
          }
        };
      } catch { this.scheduleRepair(); }
      return;
    }
    // 旧服务器不识别参数，仍用普通 JSON 握手，不打开第二路。
    if (!this.negotiated && frame.startsWith("{")) return this.deliver(frame);
    const split = frame.indexOf("\n");
    const seq = Number(frame.slice(0, split));
    if (split < 1 || split > 16 || !Number.isSafeInteger(seq) || seq < 1 || seq > this.received + 64)
      return this.fail();
    this.negotiated = true;
    path.lastData = Date.now();
    if (seq <= this.received || this.waiting.has(seq)) return;
    this.waiting.set(seq, frame.slice(split + 1));
    while (!this.closed && this.waiting.has(this.received + 1)) {
      const next = this.waiting.get(++this.received)!;
      this.waiting.delete(this.received);
      this.deliver(next);
    }
    if (this.waiting.size && this.gapTimer === null) this.gapTimer = setTimeout(() => this.fail(), 3000);
    if (!this.waiting.size && this.gapTimer !== null) {
      clearTimeout(this.gapTimer);
      this.gapTimer = null;
    }
  }

  private deliver(data: string) {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  send(data: string) {
    if (this.closed) throw new Error("会话已关闭");
    const frame = this.negotiated ? (++this.sent) + "\n" + data : data;
    let accepted = false;
    for (const path of [...this.paths]) {
      const other = this.paths.find(p => p !== path);
      if (other && other.socket.readyState === WebSocket.OPEN && Date.now() - other.lastData < 8000
          && (Date.now() - path.lastData > 15_000 || path.socket.bufferedAmount > 524_288)) {
        this.drop(path);
        continue;
      }
      if (path.socket.readyState !== WebSocket.OPEN) continue;
      try { path.socket.send(frame); accepted = true; }
      catch { if (this.paths.length > 1) this.drop(path); }
    }
    if (!accepted) throw new Error("线路均不可用");
  }

  private fail() {
    if (this.closed) return;
    this.close(4010, "消息序号异常");
    this.onclose?.(new CloseEvent("close", { code: 4010 }));
  }

  close(code?: number, reason?: string) {
    if (this.closed) return;
    this.closed = true;
    this.clearRetry();
    this.cancelJoin();
    if (this.gapTimer !== null) clearTimeout(this.gapTimer);
    this.waiting.clear();
    for (const path of this.paths) path.socket.close(code, reason);
  }
}
