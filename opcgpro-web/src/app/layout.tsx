import type { Metadata, Viewport } from "next";
import NetProvider from "@/components/NetProvider";
import AudioProvider from "@/components/audio/AudioProvider";
import LayoutSettingsProvider from "@/components/home/LayoutSettingsProvider";
import AppearanceSync from "@/components/AppearanceSync";
import { appearanceBootstrap } from "@/store/appearance";
import LanguageProvider from "@/i18n/LanguageProvider";
import { MobileDisplayProvider } from "@/components/home/MobileDisplay";
import VisualEffectsProvider from "@/components/VisualEffectsProvider";
import CardArtCacheProvider from "@/components/CardArtCacheProvider";
import "./globals.css";
import "./campaign-paper.css";
import styles from "@/components/home/Campaign.module.css";

export const metadata: Metadata = {
  title: "GrandUMI",
  description: "One Piece Card Game Online",
  icons: {
    apple: [{ url: (process.env.NEXT_PUBLIC_UI_BASE_PATH ?? "") + "/grandumi-180.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "GrandUMI",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: "#211a30",
};

const ASSET_ORIGIN = (process.env.NEXT_PUBLIC_ASSET_ORIGIN ?? "").replace(/\/+$/, "");

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full" data-visual-effects="off" suppressHydrationWarning>
      <head>
        {ASSET_ORIGIN && (
          <>
            <link rel="preconnect" href={ASSET_ORIGIN} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={ASSET_ORIGIN} />
          </>
        )}
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
      </head>
      <body className={styles.theme + " min-h-full antialiased"}>
        <AppearanceSync />
        <CardArtCacheProvider />
        <LanguageProvider>
          <VisualEffectsProvider>
            <AudioProvider>
              <MobileDisplayProvider>
                <LayoutSettingsProvider>
                  <NetProvider>{children}</NetProvider>
                </LayoutSettingsProvider>
              </MobileDisplayProvider>
            </AudioProvider>
          </VisualEffectsProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
