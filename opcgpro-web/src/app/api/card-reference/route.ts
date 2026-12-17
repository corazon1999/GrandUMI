import { lookup } from "@/lib/publicCards";
import { cardLanguages, type CardTextLanguage } from "@/lib/cardReading";
import { regionalCard, regionalQuestions } from "@/lib/regionReader";
import { localReading } from "@/lib/localReading";

export const dynamic="force-dynamic";

export async function GET(request:Request) {
  const q=new URL(request.url).searchParams;
  const card=lookup(q.get("number") || "");
  const lang=q.get("lang") as CardTextLanguage;
  const kind=q.get("kind");
  if(!card || !Object.hasOwn(cardLanguages,lang) || !["text","qa"].includes(kind || ""))
    return Response.json({error:"请指定有效卡号、资料类型和语言"},{status:400});
  const headers={"Cache-Control":"public, max-age=1800, stale-while-revalidate=3600"};
  if(kind==="qa") {
    if(lang!=="ja" && lang!=="zh-TW") return Response.json({error:"问答来源无效"},{status:400});
    try { return Response.json(await regionalQuestions(card.number,lang),{headers}); }
    catch { return Response.json({error:"官方问答暂时无法读取"},{status:503}); }
  }
  if(lang!=="zh-CN") {
    try {
      const row=await regionalCard(card.number,lang);
      if(row) return Response.json({...row,language:lang,source:"region",
        difference:!!row.effect!==!!card.effect || !!row.trigger!==!!card.trigger},{headers});
    } catch {
      return Response.json({...localReading(card,lang),pending:true},{headers:{"Cache-Control":"private, no-store"}});
    }
  }
  return Response.json({...localReading(card,lang),traits:card.keyWords,type:card.type,counter:card.counter},{headers});
}
