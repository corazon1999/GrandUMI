"use client";

import { Download, Maximize, Minimize, Smartphone, X } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Modal from "@/components/ui/Modal";
import { MOBILE_VIEWPORT_QUERY } from "@/lib/layoutSettings";
import { useLanguage } from "@/i18n/LanguageProvider";

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function currentFullscreenElement() {
  return document.fullscreenElement ?? (document as WebkitDocument).webkitFullscreenElement ?? null;
}

const HINT_KEY = "grandumi_install_hint_seen";
const MobileDisplayContext = createContext<{
  ready: boolean;
  mobile: boolean;
  standalone: boolean;
  fullscreen: boolean;
  helpOpen: boolean;
  installed: boolean;
  toggleFullscreen: () => void;
  install: () => void;
} | null>(null);

export function useMobileDisplay() {
  const value = useContext(MobileDisplayContext);
  if (!value) throw new Error("全屏操作需要移动显示组件。");
  return value;
}

export function MobileDisplayProvider({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [display, setDisplay] = useState({ ready: false, mobile: false, standalone: false, fullscreen: false, apple: false });
  const [help, setHelp] = useState<"fullscreen" | "install" | null>(null);
  const [installed, setInstalled] = useState(false);
  const [canPrompt, setCanPrompt] = useState(false);
  const closeHelp = () => setHelp(null);

  useEffect(() => {
    const mobile = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    const app = window.matchMedia("(display-mode: standalone), (display-mode: fullscreen)");
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent)
      || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const update = () => {
      // 浏览器临时全屏也会匹配 display-mode: fullscreen，保留主动退出的能力。
      const fullscreen = Boolean(currentFullscreenElement());
      const standalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
        || (app.matches && !fullscreen);
      setDisplay({ ready: true, mobile: mobile.matches, standalone, fullscreen, apple });
      if (standalone || fullscreen) setHelp(null);
    };
    const available = () => setCanPrompt(Boolean(window.grandumiInstallPrompt));
    const installedNow = () => {
      setInstalled(true);
      setCanPrompt(false);
      setHelp(null);
    };
    update();
    available();
    mobile.addEventListener("change", update);
    app.addEventListener("change", update);
    window.addEventListener("pageshow", update);
    document.addEventListener("fullscreenchange", update);
    document.addEventListener("webkitfullscreenchange", update);
    window.addEventListener("beforeinstallprompt", available);
    window.addEventListener("appinstalled", installedNow);
    return () => {
      mobile.removeEventListener("change", update);
      app.removeEventListener("change", update);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("fullscreenchange", update);
      document.removeEventListener("webkitfullscreenchange", update);
      window.removeEventListener("beforeinstallprompt", available);
      window.removeEventListener("appinstalled", installedNow);
    };
  }, []);

  async function toggleFullscreen() {
    const root = document.documentElement as WebkitElement;
    try {
      if (currentFullscreenElement()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else await (document as WebkitDocument).webkitExitFullscreen?.();
      } else if (root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: "hide" });
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      } else {
        setHelp("fullscreen");
      }
    } catch {
      setHelp("fullscreen");
    }
  }

  async function install() {
    const event = window.grandumiInstallPrompt;
    if (!event) {
      setHelp("install");
      return;
    }
    // 每个安装事件只能消费一次，必须直接在点击回调里发起请求。
    delete window.grandumiInstallPrompt;
    setCanPrompt(false);
    closeHelp();
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === "accepted") setInstalled(true);
    } catch {
      setHelp("install");
    }
  }

  return (
    <MobileDisplayContext.Provider value={{ ...display, helpOpen: help !== null, installed, toggleFullscreen, install }}>
      {children}
      <Modal open={help !== null} onClose={closeHelp}
        title={t(help === "fullscreen" ? "全屏显示" : "安装到桌面")}
        size="sm" layerClassName="z-[11000]">
        <div className="space-y-3 text-sm leading-6 text-on-surface">
          {help === "fullscreen" && <p>{t("浏览器未开启全屏，可从桌面启动 GrandUMI。")}</p>}
          {display.apple ? (
            <ol className="list-decimal space-y-1 pl-5">
              <li>{t("用 Safari 打开本站，轻点“分享”。")}</li>
              <li>{t("选择“添加到主屏幕”。")}</li>
              <li>{t("如有“作为网页 App 打开”，请开启后轻点“添加”。")}</li>
            </ol>
          ) : (
            <ol className="list-decimal space-y-1 pl-5">
              <li>{t("打开浏览器菜单，选择“安装应用”或“添加到主屏幕”。")}</li>
              <li>{t("如有多个选项，请选择“安装”。普通快捷方式可能仍显示浏览器栏。")}</li>
              <li>{t("找不到安装选项时，请用 Chrome 打开本站。")}</li>
            </ol>
          )}
          <p className="text-on-surface-muted">{t("安装后，从桌面的 GrandUMI 图标启动。")}</p>
          {canPrompt && !installed && (
            <button type="button" onClick={install} className="min-h-11 w-full rounded-lg bg-primary font-bold text-on-primary">
              {t("安装到桌面")}
            </button>
          )}
          <button type="button" onClick={closeHelp}
            className="min-h-12 w-full rounded-lg border border-outline bg-surface-subtle font-bold text-primary">
            {t("我知道了")}
          </button>
        </div>
      </Modal>
    </MobileDisplayContext.Provider>
  );
}

export function HeaderFullscreenButton() {
  const { t } = useLanguage();
  const { mobile, standalone, fullscreen, toggleFullscreen } = useMobileDisplay();
  if (!mobile || standalone || fullscreen) return null;
  return (
    <button type="button" onClick={toggleFullscreen} aria-label={t("进入全屏")} title={t("进入全屏")}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-on-primary/14 bg-black/18 text-on-primary/90 hover:bg-on-primary/14 focus-visible:outline-2 focus-visible:outline-on-primary">
      <Maximize size={19} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

export function InstallHint() {
  const { t } = useLanguage();
  const { mobile, standalone, fullscreen, installed, install } = useMobileDisplay();
  const [visible, setVisible] = useState(false);
  const eligible = mobile && !standalone && !fullscreen && !installed;

  useEffect(() => {
    if (!eligible) return;
    try {
      if (localStorage.getItem(HINT_KEY)) return;
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      // 存储受限时仍可关闭本次提示，设置里的安装入口始终可用。
    }
    setVisible(true);
  }, [eligible]);

  if (!eligible || !visible) return null;
  return (
    <aside data-install-hint className="flex min-h-12 items-center gap-1 border-b border-outline bg-primary-tint pl-3 pr-1 text-primary">
      <Smartphone size={17} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 pl-1 text-xs font-medium">{t("从桌面启动，隐藏浏览器栏")}</span>
      <button type="button" onClick={() => { setVisible(false); install(); }}
        className="min-h-11 shrink-0 px-1 text-xs font-bold focus-visible:outline-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-2 text-on-primary">
          <Download size={14} aria-hidden="true" />{t("安装到桌面")}
        </span>
      </button>
      <button type="button" aria-label={t("关闭安装提示")} onClick={() => setVisible(false)}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-surface/60 focus-visible:outline-2">
        <X size={18} aria-hidden="true" />
      </button>
    </aside>
  );
}

export function MobileDisplaySettings({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const { mobile, standalone, fullscreen, installed, install, toggleFullscreen } = useMobileDisplay();
  if (!mobile || standalone) return null;
  const DisplayIcon = fullscreen ? Minimize : Maximize;
  const action = "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-outline bg-surface px-2 text-sm font-bold text-primary";
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={action} onClick={() => { onClose(); toggleFullscreen(); }}>
        <DisplayIcon size={17} aria-hidden="true" />{t(fullscreen ? "退出全屏" : "进入全屏")}
      </button>
      {!fullscreen && !installed && (
        <button type="button" className={action} onClick={() => { onClose(); install(); }}>
          <Download size={17} aria-hidden="true" />{t("安装到桌面")}
        </button>
      )}
    </div>
  );
}
