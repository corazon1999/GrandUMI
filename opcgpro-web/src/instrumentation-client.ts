import { MOBILE_VIEWPORT_QUERY } from "@/lib/layoutSettings";

declare global {
  interface Window {
    grandumiInstallPrompt?: Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
    };
  }
}

// 浏览器可能在首页交互就绪前就发出一次性安装事件。仅接管移动端的提示。
window.addEventListener("beforeinstallprompt", (event) => {
  if (!window.matchMedia(MOBILE_VIEWPORT_QUERY).matches || !("prompt" in event)) return;
  event.preventDefault();
  window.grandumiInstallPrompt = event as Window["grandumiInstallPrompt"];
});
window.addEventListener("appinstalled", () => {
  delete window.grandumiInstallPrompt;
});
