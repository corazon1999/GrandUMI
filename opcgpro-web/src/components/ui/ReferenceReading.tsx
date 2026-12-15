"use client";

import { useEffect, useState } from "react";
import type { CardReference, OfficialQuestion } from "@/lib/officialReading";
import type { CardTextLanguage } from "@/lib/cardReading";
import { UI_BASE_PATH } from "@/lib/uiRelease";

type Report={questions:OfficialQuestion[];href:string;incomplete:boolean};
function useReference<T>(number:string,lang:string,kind:"qa"|"text",enabled:boolean) {
  const url=UI_BASE_PATH+"/api/card-reference?"+new URLSearchParams({kind,number,lang});
  const [result,setResult]=useState<{url:string;value?:T;error?:boolean}>();
  const [retry,again]=useState(0);
  useEffect(()=>{
    if(!enabled) return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try {
        const res=await fetch(url,{credentials:"omit",signal:controller.signal});
        if(!res.ok) throw new Error("资料暂时不可用");
        const value=await res.json() as T;
        if(!controller.signal.aborted) setResult({url,value});
      } catch {
        if(!controller.signal.aborted) setResult({url,error:true});
      }
    },kind==="text"?160:0);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[enabled,url,kind,retry]);
  const current=enabled && result?.url===url?result:undefined;
  return {value:current?.value,error:current?.error,reload:()=>{setResult(undefined);again(n=>n+1);}};
}

export function useRegion(number:string,lang:CardTextLanguage) {
  return useReference<CardReference>(number,lang,"text",lang!=="zh-CN");
}

export const noEffect = {
  "zh-CN": "无效果", "zh-TW": "無效果", en: "No effect", ja: "効果なし",
  fr: "Sans effet", ko: "효과 없음", th: "ไม่มีเอฟเฟกต์",
};
const triggerName = {
  "zh-CN":"触发","zh-TW":"觸發",en:"Trigger",ja:"トリガー",fr:"Déclenchement",ko:"트리거",th:"ทริกเกอร์",
};
export function ReferenceText({number,lang,initial,original}:{number:string;lang:CardTextLanguage;initial:CardReference;original:CardReference}) {
  const {value,error,reload}=useRegion(number,lang);
  const row=value ?? initial;
  const back=lang!=="zh-CN";
  return <div className="grid gap-3">
    {back && <div className="flex flex-wrap items-center gap-2 text-sm">
      <b data-no-i18n lang={row.language}>{row.name}</b>
      {row.source==="region"?<a className="underline" target="_blank" rel="noreferrer" href={row.href}>地区官方卡表 ↗</a>
        : row.source==="translation"?<span>站内译文 · 含机器翻译，请核对原文</span>:<span>显示简中原文</span>}
      {!value && !error && <small>正在核对地区卡表…</small>}
      {(error || value?.pending) && <button className="underline" onClick={reload}>地区资料暂不可用 · 重试</button>}
    </div>}
    <div data-no-i18n lang={row.language} className="grid gap-3 whitespace-pre-wrap break-words leading-7">
      <p>{row.effect || noEffect[row.language as CardTextLanguage]}</p>
      {row.trigger && <div className="border-l-2 border-amber-400 pl-3"><b>{triggerName[row.language as CardTextLanguage]}</b>　{row.trigger}</div>}
    </div>
    {row.difference && <small>该地区的效果或触发栏与站内记录不同，请核对卡号和地区规则。</small>}
    {back && <details><summary className="cursor-pointer py-2 font-bold">简中对照</summary>
      <p data-no-i18n className="whitespace-pre-wrap">{original.effect || noEffect["zh-CN"]}{original.trigger && "\n【触发】"+original.trigger}</p></details>}
  </div>;
}

export function OfficialRulings({number,defaultLanguage="zh-TW",counts,expanded=false}:{
  number:string;defaultLanguage?:"ja"|"zh-TW";counts?:Record<"ja"|"zh-TW",number>;expanded?:boolean;
}) {
  const [language,choose]=useState(defaultLanguage);
  const [opened,show]=useState(expanded);
  const [term,filter]=useState("");
  const {value,error,reload}=useReference<Report>(number,language,"qa",opened);
  const visible=value?.questions.filter(x=>("Q"+x.id+x.question+x.answer).toLowerCase().includes(term.trim().toLowerCase()));
  const href="https://"+(language==="ja"?"www":"asia-tc")+".onepiece-cardgame.com/rules/qa.php?freewords="+encodeURIComponent(number)+"&tab=cardqa&type=1";
  if(!opened) return <button className="min-h-11 font-bold underline" onClick={()=>show(true)}>读取官方问答 · 繁中 / 日本語</button>;
  return <div className="grid gap-3 text-sm leading-relaxed">
    <div className="flex flex-wrap items-center gap-2">
      {(["zh-TW","ja"] as const).map(key=><button type="button" key={key} aria-pressed={key===language}
        className="min-h-11 rounded-lg border border-current/40 px-3 font-bold aria-pressed:bg-amber-200 aria-pressed:text-slate-950"
        onClick={()=>{choose(key);filter("");}}>{key==="ja"?"日本語":"繁體中文"}{counts?" · "+counts[key]:""}</button>)}
      <a href={value?.href || href} target="_blank" rel="noreferrer" className="underline">万代原页 ↗</a>
    </div>
    {error ? <button className="min-h-11 text-left underline" onClick={reload}>官网暂不可用，点击重试或访问原页</button> :
      !value ? <span role="status">正在查询官方问答…</span> : <>
        {value.incomplete && <small>地区问答有变动，部分题号未匹配，请查看原页。</small>}
        {!value.questions.length && !value.incomplete && <p>该地区按卡号发布的问答中未找到此卡。可以切换地区查看。</p>}
        {value.questions.length>3 && <input className="min-h-11 rounded-lg border border-current/30 bg-transparent px-2"
          aria-label="筛选问答" placeholder="输入题号或原文关键词" value={term} onChange={e=>filter(e.target.value)}/>}
        {term && !visible?.length && <p>没有匹配的题目。</p>}
        {visible?.map(q=><details key={language+q.id} lang={language} data-no-i18n className="border-t border-current/20">
          <summary className="cursor-pointer py-3 font-bold"><span className="mr-2 font-mono">Q{q.id}</span>{q.question}</summary>
          <p className="whitespace-pre-wrap border-l-2 border-amber-400 pl-3">{q.answer}</p>
          <small className="mt-2 block opacity-75">{q.date}</small>
        </details>)}
      </>}
  </div>;
}
