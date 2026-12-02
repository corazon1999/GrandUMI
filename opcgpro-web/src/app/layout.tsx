import type { Metadata, Viewport } from "next";
import NetProvider from "@/components/NetProvider";
import AudioProvider from "@/components/audio/AudioProvider";
import LayoutSettingsProvider from "@/components/home/LayoutSettingsProvider";
import LanguageProvider from "@/i18n/LanguageProvider";
import VisualEffectsProvider from "@/components/VisualEffectsProvider";
import "./globals.css";
import "./campaign-paper.css";
import styles from "@/components/home/Campaign.module.css";

export const metadata: Metadata = {
  title: "GrandUMI",
  description: "One Piece Card Game Online",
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
  colorScheme: "dark",
  themeColor: "#211a30",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full" data-visual-effects="off" suppressHydrationWarning>
      <body className={styles.theme + " min-h-full antialiased"}>
        <LanguageProvider>
          <VisualEffectsProvider>
            <AudioProvider>
              <LayoutSettingsProvider>
                <NetProvider>{children}</NetProvider>
              </LayoutSettingsProvider>
            </AudioProvider>
          </VisualEffectsProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
