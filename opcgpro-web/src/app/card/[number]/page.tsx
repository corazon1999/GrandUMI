import Link from "next/link";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { lookup } from "@/lib/publicCards";
import { cardRulings } from "@/lib/cardRulings";
import { cardLanguages, officialCardPages, type CardTextLanguage } from "@/lib/cardReading";
import { translateCardText } from "@/lib/cardEffectTranslation";
import { HOME_DECK_TEMPLATES } from "@/data/homeEditorial.mjs";
import CardArtImage from "@/components/ui/CardArtImage";
import StudyShell from "@/components/study/StudyShell";
import s from "@/components/study/Study.module.css";

type Props = { params:Promise<{number:string}>; searchParams:Promise<{art?:string;lang?:string}> };
export async function generateMetadata({params}:Props) {
  const card = lookup((await params).number);
  if (!card) notFound();
  const title = card.name+" · "+card.number+" | GrandUMI";
  const description = [card.color,card.type,card.keyWords,card.effect,card.trigger].join(" ").slice(0,160);
  const request = await headers();
  const host = request.get("x-forwarded-host")?.split(",")[0].trim() || request.get("host") || "";
  const origin = /^([a-z0-9-]+\.)?grand-umi\.com$/i.test(host) ? "https://"+host :
    /^((127\.0\.0\.1|localhost)(:\d+)?)$/.test(host) ? "http://"+host : "https://grand-umi.com";
  return {title,description,metadataBase:new URL(origin),alternates:{canonical:origin+"/card/"+card.number},
    openGraph:{ title,description,images:[origin+card.sprite] }};
}

export default async function Detail({params,searchParams}:Props) {
  const code = (await params).number;
  const c = lookup(code);
  if (!c) notFound();
  if (code!==c.number) permanentRedirect("/card/"+c.number);
  const p = await searchParams;
  const lang = Object.hasOwn(cardLanguages,p.lang || "") ? p.lang as CardTextLanguage : "zh-CN";
  const n = Math.max(0, Math.min(c.arts.length-1,Math.floor(Number(p.art)) || 0));
  const effect = translateCardText(c.effect,lang);
  const faq = cardRulings(code,lang==="ja"||lang==="en"?lang:"zh-CN");
  const templates = HOME_DECK_TEMPLATES.filter(x => x.leader===code || x.entries.some(([id])=>id===code));
  return <StudyShell section="card">
    <article className={s.cardDetail}>
      <div className={s.stack}>
        <CardArtImage art={c.arts[n]} fallbackImage={n===0?c.sprite:c.image} alt={c.name} highRes eager className={s.art}/>
        <div className={s.row}>{c.arts.map((src,i) => <Link href={"?lang="+lang+"&art="+i} key={src} prefetch={false}
          className={s.btn} aria-current={i===n?"page":undefined}>{i===0?"正画":"异画 "+i}</Link>)}</div>
      </div>
      <div className={s.stack}>
        <section className={s.panel}>
          <b>{code}　{c.rarity} · {c.color} · {c.type}　{c.pending?"效果待实装":"已收录"}</b>
          <h1>{c.name}</h1>
          <p>{c.type==="领航"?"生命":"费用"} {c.cost || "—"}　力量 {c.power || "—"}　反击 {c.counter || "—"}　{c.property}　{c.keyWords}</p>
          <div className={s.row}>{Object.entries(cardLanguages).map(([k,v])=><Link key={k} href={"?lang="+k+"&art="+n}
            className={s.btn} prefetch={false} aria-current={k===lang?"page":undefined}>{v}</Link>)}</div>
          {effect.fallback && <small>该语言暂缺完整译文，显示中文原文。</small>}
          <p data-no-i18n className={s.info}>{effect.text || "暂无效果文本"}{c.trigger && "\n触发（中文） · "+c.trigger}</p>
          <div className={s.row}>
            <Link className={s.primary} href={"/home?view=catalog&card="+code}>图鉴与印次</Link>
            {officialCardPages(code).filter(x=>x.language===lang).map(x=><a key={x.language} target="_blank" rel="noreferrer" className={s.btn}
              href={x.href}>官方卡表{x.manual?"（请按卡号检索）":""} ↗</a>)}
            {c.type==="领航" && <Link className={s.btn} href={"/home?view=stats&leader="+code}>查看环境</Link>}
          </div>
          <small>{c.set}　{c.cartograph}</small>
        </section>
        {templates.map(t=><section className={s.panel} key={t.id}>
          <h2>{t.title}</h2><p>{t.description}</p>
          {code==="OP14-039" && <p>带 4 张时起手五张至少见一张的概率为 35.3%，带 2 张时为 19.2%。</p>}
          <div className={s.row}><Link className={s.primary} href={"/home?view=builder&template="+t.id}>复制模板组卡</Link>
            {t.id==="green-mihawk" && <Link className={s.btn} href="/study?tab=first">练习起手</Link>}</div>
        </section>)}
        <section className={s.panel}><h2>规则问答</h2>
          {faq?.entries.length ? faq.entries.map((x,i)=><details key={i}><summary>{x.question}</summary><p>{x.answer}</p>
            <a className={s.link} href={x.href} target="_blank" rel="noreferrer">查看出处 ↗</a></details>) : <p>本地未收录该卡问答。</p>}
          {faq && <a className={s.link} href={faq.direct} target="_blank" rel="noreferrer">查询官方问答 ↗</a>}
        </section>
      </div>
    </article>
  </StudyShell>;
}
