import Link from "next/link";
import { packs, search } from "@/lib/publicCards";
import { hasQuestions } from "@/lib/cardDirectory";
import { cardLanguages, type CardTextLanguage } from "@/lib/cardReading";
import StudyShell from "@/components/study/StudyShell";
import CardArtImage from "@/components/ui/CardArtImage";
import s from "@/components/study/Study.module.css";

export const metadata = {title: "卡库索引 · 收录与翻译进度 | GrandUMI"};
export default async function Index({ searchParams }: { searchParams: Promise<{ q?:string; pack?:string; page?:string; lang?:string; qa?:string }> }) {
  const params = await searchParams;
  const q = String(params.q || "").trim().slice(0,100);
  const pack = params.pack && packs.includes(params.pack) ? params.pack : "";
  const lang = Object.hasOwn(cardLanguages,params.lang || "") ? params.lang as CardTextLanguage : "zh-CN";
  const onlyQuestions=params.qa==="1";
  const stats = search(q,pack,lang,onlyQuestions);
  const pages = Math.max(1,Math.ceil(stats.matches.length/30));
  const page = Math.max(1,Math.min(pages,Math.floor(Number(params.page)) || 1));
  const href = (num:number) => "/card?"+new URLSearchParams({q,pack,lang,page:String(num),qa:onlyQuestions?"1":"0"});
  return <StudyShell section="card">
    <section className={s.panel}>
      <h1>卡库索引</h1>
      <form className={s.row}>
        <input type="search" className="flex-1 min-w-44" name="q" aria-label="检索" defaultValue={q} placeholder="卡号、卡名、别名、卡文或特征" maxLength={100}/>
        <select name="pack" aria-label="卡集" defaultValue={pack}><option value="">全部卡集</option>{packs.map(x => <option key={x}>{x}</option>)}</select>
        <select name="lang" aria-label="卡文语言" defaultValue={lang}>{Object.entries(cardLanguages).map(([code,text]) =>
          <option key={code} value={code}>{text}</option>)}</select>
        <label className="flex min-h-11 cursor-pointer items-center gap-2"><input name="qa" type="checkbox" value="1" defaultChecked={onlyQuestions}/>有官方问答</label>
        <button className={s.primary}>检索</button>
      </form>
      <p className={s.info}>{pack || "全库"} · {stats.total} 个卡号　中文名 {stats.names}　卡图清单 {stats.artwork}　效果文本 {stats.effects}　含问答 {stats.rulings}　待实装 {stats.pending}
        <br/>{cardLanguages[lang]} · 站内正文及触发 {stats.translated} / {stats.effects}　无效果的卡另计。
        {stats.regional!=null && <>地区官方卡表匹配 {stats.regional} 个卡号。站内译文含机器翻译，请核对地区原文。</>}</p>
      <div className={s.row}><small>试试</small>{["Coffin Boat","ミホーク","索隆","OP14-020"].map(x => <Link key={x} className={s.link} href={"/card?q="+encodeURIComponent(x)+"&lang="+lang}>{x}</Link>)}</div>
    </section>
    <div className={s.row}><b>{stats.matches.length} 个结果 · {page} / {pages}</b>
      {page>1 && <Link href={href(page-1)} className={s.btn}>上一页</Link>}
      {page<pages && <Link href={href(page+1)} className={s.btn}>下一页</Link>}
      <Link href="/card" className={s.link}>清除条件</Link></div>
    {!stats.matches.length && <p>没有匹配项。可去掉卡集限制，或用 OP14-039 这样的完整卡号检索。</p>}
    <div className={s.gallery}>{stats.matches.slice((page-1)*30,page*30).map(c =>
      <Link key={c.number} prefetch={false} href={"/card/"+c.number+"?lang="+lang}>
        <CardArtImage art={c.arts[0]} fallbackImage={c.sprite} alt={c.name} sizes="170px"/>
        <b data-no-i18n>{c.display}</b><small>{c.number} · {c.type} {c.cost}{hasQuestions(c.number)?" · 问答":""}</small>
      </Link>)}</div>
  </StudyShell>;
}
