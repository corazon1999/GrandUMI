const STORAGE_KEY = "grandumi_ws_endpoint_quality_v1";
interface EndpointObservation {
  url: string;
  succeededAt: number;
  rttMs: number | null;
  measuredAt: number;
  samples?: number;
}

type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

/** 线路成功记忆只短暂兜底；有双方近期 RTT 时优先实测更快的线路。 */
export class EndpointPreferences {
  private observations = new Map<string, EndpointObservation>();

  constructor(
    private readonly storage: PreferenceStorage | null = browserStorage(),
    private readonly clock: () => number = Date.now,
  ) {
    try {
      const entries: unknown = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? "[]");
      if (!Array.isArray(entries)) return;
      for (const entry of entries.slice(0, 16)) {
        if (!entry || typeof entry.url !== "string"
            || !Number.isFinite(entry.succeededAt) || !Number.isFinite(entry.measuredAt)
            || (entry.rttMs !== null && !validRtt(entry.rttMs))) continue;
        this.observations.set(entry.url, entry as EndpointObservation);
      }
    } catch {
      // 隐私模式、旧版记忆和损坏缓存均回退到配置顺序。
    }
  }

  recordSuccess(url: string) {
    const previous = this.observations.get(url);
    this.save({ url, succeededAt: this.clock(), rttMs: previous?.rttMs ?? null,
      samples: previous?.samples, measuredAt: previous?.measuredAt ?? 0 });
  }

  recordRtt(url: string, rttMs: number) {
    if (!validRtt(rttMs)) return;
    const previous = this.observations.get(url);
    const measuredAt = this.clock();
    const fresh = previous && measuredAt >= previous.measuredAt && measuredAt - previous.measuredAt < 300_000;
    const samples = fresh && Number.isInteger(previous.samples) ? previous.samples! : 0;
    this.save({ url, succeededAt: previous?.succeededAt ?? 0, rttMs, measuredAt, samples: Math.min(3, samples + 1) });
  }

  rank(endpoints: string[]): string[] {
    // 输入已经按运行时清单中的同级入口排序，此处保留主备边界。
    return [...endpoints];
  }

  /** 只用于清单显式声明为同级的连续主入口。保留配置顺序作为小幅波动时的首选。 */
  rankPeers(endpoints: string[]): string[] {
    if (endpoints.length < 2) return endpoints;
    const now = this.clock();
    const times: number[] = [];
    for (const url of endpoints) {
      const sample = this.observations.get(url);
      if (!sample || sample.samples !== 3 || sample.rttMs === null
        || now < sample.measuredAt || now - sample.measuredAt >= 300_000) return endpoints;
      times.push(sample.rttMs);
    }
    const fastest = Math.min(...times);
    if (times[0] - fastest < Math.max(30, times[0] * 0.15)) return endpoints;
    const winner = endpoints[times.indexOf(fastest)];
    return [winner, ...endpoints.filter(url => url !== winner)];
  }

  private save(entry: EndpointObservation) {
    this.observations.delete(entry.url);
    this.observations.set(entry.url, entry);
    while (this.observations.size > 16) this.observations.delete(this.observations.keys().next().value!);
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify([...this.observations.values()]));
    } catch {
      // 存储不可用时仍使用当前页面内的测量结果。
    }
  }
}

function validRtt(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value < 10_000;
}

function browserStorage(): PreferenceStorage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}
