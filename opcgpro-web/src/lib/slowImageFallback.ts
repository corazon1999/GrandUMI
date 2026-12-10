export const SLOW_IMAGE_FALLBACK_MS = 2_000;

let sharedObserver: IntersectionObserver | null = null;
const sharedHandlers = new WeakMap<Element, () => void>();

function observeWithSharedObserver(target: Element, onIntersect: () => void): () => void {
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const handler = sharedHandlers.get(entry.target);
          if (handler) {
            sharedHandlers.delete(entry.target);
            sharedObserver?.unobserve(entry.target);
            handler();
          }
        }
      },
      { rootMargin: "300px" },
    );
  }
  sharedHandlers.set(target, onIntersect);
  sharedObserver.observe(target);
  return () => {
    sharedHandlers.delete(target);
    sharedObserver?.unobserve(target);
  };
}

/** 只为进入视口的未完成图片设置一次慢请求回退；离屏、换图和卸载均可取消。 */
export function watchSlowImage({
  image,
  source,
  onSlow,
  timeoutMs = SLOW_IMAGE_FALLBACK_MS,
  schedule = setTimeout,
  cancel = clearTimeout,
  createObserver,
}: {
  image: HTMLImageElement;
  source: string;
  onSlow: () => void;
  timeoutMs?: number;
  schedule?: typeof setTimeout;
  cancel?: typeof clearTimeout;
  createObserver?: (callback: IntersectionObserverCallback) => IntersectionObserver;
}): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let unobserve: (() => void) | undefined;
  const stop = () => {
    stopped = true;
    if (timer !== null) cancel(timer);
    unobserve?.();
    unobserve = undefined;
    image.removeEventListener("load", stop);
    image.removeEventListener("error", stop);
  };
  const start = () => {
    if (stopped || timer !== null || image.src !== source || (image.complete && image.naturalWidth > 0)) return;
    unobserve?.();
    unobserve = undefined;
    timer = schedule(() => {
      const shouldFallback = !stopped && image.isConnected && image.src === source
        && !(image.complete && image.naturalWidth > 0);
      stop();
      if (shouldFallback) onSlow();
    }, timeoutMs);
  };
  if (image.src !== source || (image.complete && image.naturalWidth > 0)) return stop;
  image.addEventListener("load", stop);
  image.addEventListener("error", stop);
  if (createObserver) {
    const observer = createObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) start();
    });
    observer.observe(image);
    unobserve = () => observer.disconnect();
  } else if (typeof IntersectionObserver !== "undefined") {
    unobserve = observeWithSharedObserver(image, start);
  } else {
    start();
  }
  return stop;
}
