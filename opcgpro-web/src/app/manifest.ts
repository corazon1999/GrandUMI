import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GrandUMI",
    short_name: "GrandUMI",
    description: "GrandUMI 在线卡牌对战",
    // 桌面入口跟随当前发布版本，避免升级后仍然打开旧版页面。
    id: "/",
    scope: "/",
    start_url: "/",
    display: "fullscreen",
    background_color: "#211a30",
    theme_color: "#211a30",
    icons: [
      { src: "./grandumi-192.png", sizes: "192x192", type: "image/png" },
      { src: "./grandumi-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
