import { DATA_VERSION, WEBP_ONLY_CATALOG_PATHS } from "@/data/dataVersion";
import type { CardData } from "@/types/card";
import { CARD_IMAGE_BASE_VERSION, CARD_IMAGE_REVISIONS } from "@/data/cardImageVersions";
import { CATALOG_IMAGE_VARIANTS } from "./catalogImageVariants.mjs";

// 浏览器统一使用 WebP 派生图；PNG/JPG 原图仅作为缺失派生图时的回退。
// - /cards-thumb/：宽 128，小卡、网格和列表使用。
// - /cards-webp/：最大宽 960，悬停、详情和全屏大图使用。
// - /sprites-thumb/：旧 sprites 资源已有的 400px WebP 派生图。
// 外部 URL、data URL 和已经是派生图的路径保持原样。

export const CARD_BACK_SRC = "/sprites-thumb/CardBack.webp";
const PRODUCTION_HOSTS = new Set(["ygo.grand-umi.com", "grand-umi.com"]);
const PRODUCTION_DIRECT_ORIGIN = "https://direct.grand-umi.com";
const CONFIGURED_ASSET_ORIGIN = (process.env.NEXT_PUBLIC_ASSET_ORIGIN ?? "").replace(/\/+$/, "");
// 保留已上线图片的缓存地址；以后只对内容变化的图片追加独立修订。

const CARD_SOURCE_RE = /^\/cards\/(.+?)\.(png|jpe?g)([?#].*)?$/i;
const webpOnlyCatalogPaths = new Set(WEBP_ONLY_CATALOG_PATHS);
const SPRITE_SOURCE_RE = /^\/sprites\/(.+?)\.(png|jpe?g)([?#].*)?$/i;

type ArtVariants = Record<"thumb" | "display" | "original" | "192" | "256" | "384", string>;
type LiveArt = Record<string, ArtVariants>;
const manifests = new Map<string, LiveArt>();
const pathsByCard = new Map<string, Map<string, string[]>>();
const requests = new Map<string, Promise<void>>();
const subscribers = new Set<() => void>();
const versions = {
  lobby: { release: "", art: "builtin" },
  room: { release: "", art: "builtin" },
};
const requested = { lobby: "", room: "" };
type ArtScope = keyof typeof versions;
function currentArtScope(): ArtScope {
  return typeof window !== "undefined" && /^\/(?:ui\/[a-f0-9]{40}\/)?(game|spectate|replay)(\/|$)/.test(window.location.pathname) ? "room" : "lobby";
}
export function currentContentVersion() { return versions[currentArtScope()].release; }
export function currentArtVersion() {
  const id = versions[currentArtScope()].art;
  return id;
}
export function subscribeCardArt(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
function notifyArt() { subscribers.forEach(listener => listener()); }
export async function selectCardContent(scope: ArtScope, release: string, art: string) {
  if (art !== "builtin" && !/^[a-f0-9]{64}$/.test(art)) throw new Error("图集版本格式无效");
  requested[scope] = release;
  const present = (readyArt: string) => {
    if (requested[scope] !== release || (versions[scope].release === release && versions[scope].art === readyArt)) return;
    versions[scope] = { release, art: readyArt };
    notifyArt();
  };
  if (art === "builtin" || manifests.has(art)) { present(art); return; }
  if (scope === "room") present("loading");
  if (!requests.has(art)) {
    requests.set(art, (async () => {
      const response = await fetch(`/card-assets/${art}.json`);
      if (!response.ok) throw new Error("图集加载失败");
      const bytes = await response.arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
      if (hash !== art) throw new Error("图集摘要不一致");
      const manifest = JSON.parse(new TextDecoder().decode(bytes)) as LiveArt;
      const paths = new Map<string, string[]>();
      for (const source of Object.keys(manifest)) {
        const number = source.match(/^\/cards\/[^/]+\/([A-Z0-9]+-\d{3})/)?.[1];
        if (number) paths.set(number, [...(paths.get(number) ?? []), source]);
      }
      pathsByCard.set(art, paths);
      manifests.set(art, manifest);
    })().finally(() => requests.delete(art)));
  }
  await requests.get(art);
  present(art);
}
function hotImage(source: string, kind: keyof ArtVariants) {
  if (currentArtVersion() === "loading" && CARD_SOURCE_RE.test(source)) return CARD_BACK_SRC;
  const file = manifests.get(currentArtVersion())?.[source.split(/[?#]/, 1)[0]]?.[kind];
  return file ? `/card-assets/${file}` : undefined;
}
export function withContentArtwork(card: CardData): CardData {
  const extra = pathsByCard.get(currentArtVersion())?.get(card.number)?.filter(path => !card.sprites.includes(path));
  return extra?.length ? { ...card, sprites: [...card.sprites, ...extra] } : card;
}

function withCardAssetVersion(path: string, suffix?: string): string {
  const revision = CARD_IMAGE_REVISIONS[path] ?? CARD_IMAGE_BASE_VERSION;
  if (!suffix) return `?v=${revision}`;
  if (suffix.startsWith("?")) {
    const hashIndex = suffix.indexOf("#");
    const query = hashIndex < 0 ? suffix : suffix.slice(0, hashIndex);
    const hash = hashIndex < 0 ? "" : suffix.slice(hashIndex);
    return `${query}&r=${revision}${hash}`;
  }
  return `?v=${revision}${suffix}`;
}

function mapLocalSource(
  src: string,
  cardDirectory: "cards-thumb" | "cards-webp",
): string {
  const cardMatch = src.match(CARD_SOURCE_RE);
  if (cardMatch) {
    const hot = hotImage(src, cardDirectory === "cards-thumb" ? "thumb" : "display");
    if (hot) return hot;
    return `/${cardDirectory}/${cardMatch[1]}.webp${withCardAssetVersion(cardMatch[1], cardMatch[3])}`;
  }

  const spriteMatch = src.match(SPRITE_SOURCE_RE);
  if (spriteMatch) {
    return `/sprites-thumb/${spriteMatch[1]}.webp${spriteMatch[3] ?? `?v=${DATA_VERSION}`}`;
  }

  return src;
}

/** 配置静态资源域名后，将本地 public 资源统一交给该域名。 */
export function assetSrc(src: string): string {
  if (src.startsWith("/card-assets/")) return src;
  if (!CONFIGURED_ASSET_ORIGIN || !src.startsWith("/") || src.startsWith("//")) return src;
  return `${CONFIGURED_ASSET_ORIGIN}${src}`;
}

/** 小尺寸展示图：对战卡牌、网格、列表、领袖头像等。 */
export function thumbSrc(src?: string | null): string {
  return assetSrc(mapLocalSource(src || CARD_BACK_SRC, "cards-thumb"));
}

/** 图鉴根据卡片的实际显示宽度和屏幕像素密度选择清晰图。 */
export function catalogImageSrcSet(src: string, options?: { direct?: boolean }): string | undefined {
  if (currentArtVersion() === "loading") return undefined;
  const match = src.match(CARD_SOURCE_RE);
  if (!match) return undefined;
  const [, path, , suffix] = match;
  const resolveUrl = (url: string) => (options?.direct ? directAssetSrc(url) ?? url : url);
  const hot = hotImage(src, "192");
  if (hot) return CATALOG_IMAGE_VARIANTS.map(({ width }) =>
    `${resolveUrl(hotImage(src, String(width) as keyof ArtVariants)!)} ${width}w`).join(", ");
  // 热更新图集优先。旧卡没有内置 AVIF 时，让 picture 直接使用现有的 WebP。
  if (webpOnlyCatalogPaths.has(path)) return undefined;
  const version = withCardAssetVersion(path, suffix);
  return CATALOG_IMAGE_VARIANTS.map(({ directory, width }) =>
    `${resolveUrl(assetSrc(`/${directory}/${path}.avif${version}`))} ${width}w`,
  ).join(", ");
}

/** 大尺寸展示图：悬停预览、详情面板、Leader 开场和全屏大图。 */
export function displaySrc(src?: string | null): string {
  return assetSrc(mapLocalSource(src || CARD_BACK_SRC, "cards-webp"));
}

/**
 * Cloudflare 线路迟迟没有返回首字节时，允许图片切换到同一台源站的 IPv4 直连入口。
 * 只在正式主域启用，避免本地和测试环境意外跨环境读取资源。
 */
export function directAssetSrc(src: string): string | null {
  if (typeof window === "undefined" || !PRODUCTION_HOSTS.has(window.location.hostname)) return null;

  const source = new URL(src, window.location.href);
  const configuredOrigin = CONFIGURED_ASSET_ORIGIN
    ? new URL(CONFIGURED_ASSET_ORIGIN).origin
    : window.location.origin;
  if (source.origin !== window.location.origin && source.origin !== configuredOrigin) return null;
  return new URL(`${source.pathname}${source.search}${source.hash}`, PRODUCTION_DIRECT_ORIGIN).href;
}

function imageFallbackSources(candidates: Array<string | null | undefined>): string[] {
  const sources: string[] = [];
  for (const source of candidates) {
    if (!source || sources.includes(source)) continue;
    const localSource = CONFIGURED_ASSET_ORIGIN && source.startsWith(`${CONFIGURED_ASSET_ORIGIN}/`)
      ? source.slice(CONFIGURED_ASSET_ORIGIN.length) : source;
    const original = localSource.match(CARD_SOURCE_RE);
    const hashIndex = source.indexOf("#");
    const beforeHash = hashIndex < 0 ? source : source.slice(0, hashIndex);
    const hash = hashIndex < 0 ? "" : source.slice(hashIndex);
    const replacement = original && hotImage(localSource, "original");
    const originals = replacement ? [replacement] : original
      ? [assetSrc(`/cards/${original[1]}.webp${withCardAssetVersion(original[1], original[3])}`),
          `${beforeHash}${beforeHash.includes("?") ? "&" : "?"}fallback=original-v1${hash}`]
      : [source];
    for (const candidate of originals) {
      if (!sources.includes(candidate)) sources.push(candidate);
      const directSource = directAssetSrc(candidate);
      if (directSource && !sources.includes(directSource)) sources.push(directSource);
    }
  }
  return sources;
}

function absoluteImageSrc(src: string): string {
  return typeof window === "undefined" ? src : new URL(src, window.location.href).href;
}

/** 异画资源缺失时回退同卡默认画面，避免整张卡退化为文字占位。 */
function alternateBaseCardSrc(src: string): string | null {
  const base = src.replace(/_\d{2}(?=\.(?:png|jpe?g)(?:[?#]|$))/i, "");
  return base === src ? null : base;
}

/** React 图片状态在加载失败时取得下一个候选，确保不会在原图和外部图之间循环。 */
export function nextCardImageSrc(
  currentSrc: string,
  rawSrc: string,
  externalSrc: string | null | undefined,
  variant: "thumb" | "display",
): string {
  const derivedSrc = variant === "thumb" ? thumbSrc(rawSrc) : displaySrc(rawSrc);
  const lowResolutionSrc = variant === "display" ? thumbSrc(rawSrc) : null;
  const baseRawSrc = alternateBaseCardSrc(rawSrc);
  const baseDerivedSrc = baseRawSrc
    ? (variant === "thumb" ? thumbSrc(baseRawSrc) : displaySrc(baseRawSrc))
    : null;
  const baseLowResolutionSrc = variant === "display" && baseRawSrc
    ? thumbSrc(baseRawSrc)
    : null;
  const sources = imageFallbackSources([
    derivedSrc,
    lowResolutionSrc,
    baseDerivedSrc,
    baseLowResolutionSrc,
    derivedSrc !== rawSrc ? rawSrc : null,
    baseRawSrc,
    externalSrc,
    CARD_BACK_SRC,
  ]);
  const currentIndex = sources.findIndex((source) => absoluteImageSrc(source) === absoluteImageSrc(currentSrc));
  return currentIndex >= 0 ? (sources[currentIndex + 1] ?? currentSrc) : (sources[0] ?? currentSrc);
}

/** 判断路径是否为缩略图(用于加载失败时回退原图) */
export function isThumbSrc(src: string): boolean {
  return src.startsWith("/cards-thumb/") || src.startsWith("/sprites-thumb/");
}

/** 判断路径是否为本项目生成的 WebP 派生资源。 */
export function isDerivedImageSrc(src: string): boolean {
  return isThumbSrc(src) || src.startsWith("/cards-webp/");
}

/**
 * 给原生 img/Next Image 的 onError 使用，按顺序尝试原图、外部图和卡背。
 * 组件无需为很少发生的派生图缺失单独维护 React 状态。
 */
export function advanceImageFallback(
  image: HTMLImageElement,
  candidates: Array<string | null | undefined>,
): void {
  const sources = imageFallbackSources([...candidates, CARD_BACK_SRC]);
  const signature = sources.join("\n");
  if (image.dataset.fallbackSignature !== signature) {
    image.dataset.fallbackSignature = signature;
    image.dataset.fallbackIndex = "0";
  }

  let index = Number(image.dataset.fallbackIndex ?? "0");
  while (index < sources.length) {
    const next = sources[index++];
    image.dataset.fallbackIndex = String(index);
    const absoluteNext = new URL(next, window.location.href).href;
    if (absoluteNext !== image.src) {
      image.src = next;
      return;
    }
  }
}
