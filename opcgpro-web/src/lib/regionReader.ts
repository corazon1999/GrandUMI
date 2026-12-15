import series from "@/data/koreanSeries.json";
import { cardDirectory, type Region, type QuestionLanguage } from "./cardDirectory";
import { parseCards, parseQuestions } from "./officialReading";

const hosts = {ja:"www","zh-TW":"asia-tc",en:"en",fr:"fr",th:"asia-th"};
const origin = (language:keyof typeof hosts) => "https://"+hosts[language]+".onepiece-cardgame.com";
type Page<T> = { expires:number; task:Promise<Map<string,T>> };

// 同一卡包的请求合并。只缓存文本字段，过期刷新失败时保留上一份可用资料。
function reader<T>(parse:(html:string,korean:boolean)=>Map<string,T>,max:number) {
  const pages = new Map<string,Page<T>>();
  let fetching=0;
  return (url:string,korean=false) => {
    const prev=pages.get(url);
    if(prev && prev.expires>Date.now()) return prev.task;
    if(fetching>=6) return prev?.task ?? Promise.reject(new Error("资料请求繁忙"));
    fetching++;
    const task=(async()=>{
      const res=await fetch(url,{signal:AbortSignal.timeout(15000),credentials:"omit",redirect:"error",cache:"no-store"});
      if(!res.ok || Number(res.headers.get("content-length"))>10_000_000) throw new Error("地区资料暂不可用");
      const body=await res.text();
      if(body.length>10_000_000) throw new Error("地区资料过大");
      const rows=parse(body,korean);
      if(!rows.size) throw new Error("地区资料结构已更新");
      return rows;
    })().catch(error=>{
      const current=pages.get(url);
      if(current) current.expires=Date.now()+30000;
      if(prev) return prev.task;
      throw error;
    }).finally(()=>{fetching--;});
    pages.set(url,{task,expires:Date.now()+6*3600000});
    if(pages.size>max) pages.delete(pages.keys().next().value!);
    return task;
  };
}

const readPack=reader(parseCards,128);
const readQa=reader(parseQuestions,2);

export async function regionalCard(number:string,language:Region) {
  const id=cardDirectory(number)?.[language]?.[0];
  if(!id) return;
  const [group,page]=id.split("_");
  const href=language==="ko" ?
    "https://onepiece-cardgame.kr/cardlist.do?page="+page+"&size=20&series="+encodeURIComponent((series as Record<string,string>)[group]) :
    origin(language)+"/cardlist/?series="+id;
  const row=(await readPack(href,language==="ko")).get(number);
  if(!row) throw new Error("地区卡号未匹配");
  return {...row,href};
}

export async function regionalQuestions(number:string,language:QuestionLanguage) {
  const root=origin(language)+"/rules/qa.php";
  const rows=await readQa(root+"?tab=cardqa&type=1");
  const questions=rows.get(number) || [];
  const ids=cardDirectory(number)?.[language==="ja"?"qaja":"qazh-TW"] || [];
  const incomplete=ids.some(id=>!questions.some(q=>q.id===id));
  const href=root+"?freewords="+encodeURIComponent(number)+"&tab=cardqa&type=1";
  return {language,href,questions,incomplete};
}
