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
  probePaths?(id: string): void;
  resetProbes?(): void;
  onpaired?: () => void;
  pathStats?(): PathStats[];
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

export type PathStats = {
  route: "direct" | "proxy";
  open: boolean;
  rttMs: number | null;
  silentMs: number;
  misses: number;
  recoveries: number;
};
type Path = {
  socket: WebSocket; url: string; lastData: number;
  pending: Map<string, number>; rtt: number | null; lastPong: number;
};

export class DualPathSocket implements GameSocket {
  onpaired?: () => void;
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
  private readonly history = new Map<string, { misses: number; recoveries: number; last: number; rtt: number | null }>();

  // 探针在同一条物理连接上原路返回，不通过业务序号或另一条线路代答。
  probePaths(id: string) {
    if (!this.protecting || this.closed) return;
    const now = Date.now();
    for (const path of this.paths) {
      if (path.socket.readyState !== WebSocket.OPEN) continue;
      const stats = this.history.get(path.url)!;
      for (const [key, at] of path.pending) {
        if (now - at < 10_000) continue;
        path.pending.delete(key);
        stats.misses++;
      }
      try {
        path.socket.send("@probe " + id);
        path.pending.set(id, now);
      } catch { stats.misses++; }
    }
  }

  resetProbes() {
    for (const path of this.paths) {
      path.pending.clear();
      path.lastPong = Date.now();
      path.rtt = null;
    }
  }

  pathStats(): PathStats[] {
    if (!this.protecting) return [];
    const now = Date.now();
    return [...this.history].map(([url, stats]) => {
      const path = this.paths.find(p => p.url === url);
      return {
        route: url === direct ? "direct" : "proxy",
        open: !this.closed && path?.socket.readyState === WebSocket.OPEN,
        rttMs: path ? path.rtt : stats.rtt,
        silentMs: Math.max(0, now - (path ? path.lastPong : stats.last)),
        misses: stats.misses, recoveries: stats.recoveries,
      };
    });
  }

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
    if (playing) {
      this.resetProbes();
      this.offer();
    } else {
      this.clearRetry();
      this.cancelJoin();
      if (this.paths.length > 1) {
        const [a, b] = this.paths;
        // 结算时保留仍在回包的线路，避免刚好把最后一条可用线路关掉。
        const keepSecond = b.socket.readyState === WebSocket.OPEN && (a.socket.readyState !== WebSocket.OPEN
          || b.lastData - a.lastData > 8000 || (b.rtt !== null && b.lastPong - a.lastPong > 10_000));
        this.drop(keepSecond ? a : b);
      }
    }
  }

  private open(url: string, mode: string): Path {
    const socket = new WebSocket(url + "?transport=" + mode);
    const path: Path = { socket, url, lastData: Date.now(), pending: new Map(), rtt: null, lastPong: Date.now() };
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
    const stats = this.history.get(path.url);
    if (stats) stats.misses += path.pending.size;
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
      path.lastPong = path.lastData;
      const prior = this.history.get(path.url);
      if (prior) prior.recoveries++;
      else this.history.set(path.url, { misses: 0, recoveries: 0, last: path.lastData, rtt: null });
      // 不能把加入前的静默期算作两条线路的质量差异。
      this.paths[0].lastData = path.lastData;
      this.paths.push(path);
      this.onpaired?.();
      return;
    }
    if (!this.paths.includes(path)) return;
    if (frame.startsWith("@probe ")) {
      const id = frame.slice(7);
      const sent = path.pending.get(id);
      if (sent === undefined) return;
      path.pending.delete(id);
      const stats = this.history.get(path.url)!;
      const now = Date.now();
      if (now - path.lastPong >= 10_000) stats.recoveries++;
      stats.last = path.lastPong = now;
      stats.rtt = path.rtt = Math.max(0, now - sent);
      return;
    }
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
    if (!this.history.has(path.url))
      this.history.set(path.url, { misses: 0, recoveries: 0, last: path.lastData, rtt: null });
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
          && (Date.now() - path.lastData > 15_000 || path.socket.bufferedAmount > 524_288
            || (other.rtt !== null && Date.now() - other.lastPong < 8000
              && path.pending.size >= 2 && Date.now() - path.lastPong > 15_000))) {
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
