"use client";

import { useEffect } from "react";

/**
 * 页面加载完成后注册轻量卡图 Service Worker，将带版本号的 AVIF/WebP 卡图持久化到 Cache Storage。
 * 注册失败或浏览器不支持时静默跳过，不影响常规图片加载。
 */
export default function CardArtCacheProvider() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    if (!window.isSecureContext) return;

    const register = () => {
      navigator.serviceWorker
        .register("/card-art-sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => { /* 隐私模式或环境限制下忽略即可 */ });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  return null;
}
