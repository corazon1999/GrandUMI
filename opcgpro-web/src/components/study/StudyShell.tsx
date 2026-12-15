"use client";
import Link from "next/link";
import { useLanguage, type Locale } from "@/i18n/LanguageProvider";
import { publicSiteActions, SiteHeader } from "@/components/home/SiteNavigation";
import { useNetStore } from "@/store/netStore";
import s from "./Study.module.css";

export default function StudyShell({ children, section }: { children: React.ReactNode; section: string }) {
  const { locale, setLocale } = useLanguage();
  const loggedIn = useNetStore(x => x.loggedIn);
  const tabs = [["lobby","公开大厅","/study"],["first","起手挑战","/study?tab=first"],
    ["train","决策训练","/study?tab=train"],["author","我的题谱","/study?tab=author"],
    ["card","卡库索引","/card"],["report","赛事战报","/tournaments/results"]];
  return <div data-paper-ui className={s.shell}>
    <SiteHeader guest={!loggedIn} actions={publicSiteActions}>
      <select aria-label="界面语言" data-no-i18n value={locale} className="min-h-11 bg-transparent font-bold"
        onChange={e => setLocale(e.target.value as Locale)}>
        <option value="zh-CN">简体中文</option><option value="ja">日本語</option><option value="en">English</option>
      </select>
    </SiteHeader>
    <main className={s.scroll} key={section}>
      <div className={s.page}>
        <nav className={s.row}>{tabs.map(([id,title,url]) => <Link key={id} className={s.btn} prefetch={false}
          aria-current={section===id ? "page" : undefined} href={url}>{title}</Link>)}</nav>
        {children}
      </div>
    </main>
  </div>;
}
