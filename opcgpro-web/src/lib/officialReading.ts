export type RegionalText = {name:string; effect:string; trigger:string};
export type OfficialQuestion = {id:number; date:string; question:string; answer:string};
export type CardReference = {
  language:string; name:string; effect:string; trigger:string; href?:string;
  source:"region"|"translation"|"local"; pending?:boolean; difference?:boolean;
};

// 只读取固定栏目，所有输出作为普通文本交给 React。HTML、图片、脚本都不进入客户端。
function plain(s:string) {
  return s.replace(/<h3\b[^>]*>[\s\S]*?<\/h3>/gi,"").replace(/<br\b[^>]*>/gi,"\n")
    .replace(/<[^>]*>/g,"").replace(/\r/g,"").replace(/&(#x[0-9a-f]+|#\d+|amp|nbsp|quot|apos|lt|gt);/gi,(_,entity:string)=>{
      if(entity.startsWith("#")) {
        const value = entity[1]==="x" ? parseInt(entity.slice(2),16) : Number(entity.slice(1));
        return value>=0 && value<=0x10ffff ? String.fromCodePoint(value) : "";
      }
      return ({amp:"&",nbsp:" ",quot:'"',apos:"'",lt:"<",gt:">"} as Record<string,string>)[entity] || "";
    }).trim();
}
const valid=/^(?:[A-Z]+\d{2}|P)-\d{3}$/;

export function parseCards(html:string, korean=false) {
  const entries=new Map<string,RegionalText>();
  for(const part of html.split(korean?'<button class="item">':'<dl class="modalCol" id="').slice(1)) {
    const block=part.split(korean?"</button>":"</dl>",1)[0];
    function field(key:string) {
      const tag=korean?"p":"div";
      const s=block.split('<'+tag+' class="'+key+'">',2)[1] || "";
      return plain(s.split(korean?"<p ":"</div>",1)[0]);
    }
    const raw=korean?field("cardNumber"):block.split('"',1)[0];
    const number=raw.split("_",1)[0];
    if(!valid.test(number) || (entries.has(number) && raw!==number)) continue;
    const name=field("cardName");
    const effect=field(korean?"cardText":"text");
    const trigger=field(korean?"cardTrigger":"trigger");
    if(name && block.includes(korean?'class="cardText"':'class="text"'))
      entries.set(number,{name,effect:effect==="-"?"":effect,trigger:trigger==="-"?"":trigger});
  }
  return entries;
}

export function parseQuestions(html:string) {
  const entries=new Map<string,OfficialQuestion[]>();
  // 同页包含通用规则、按商品和按卡号三个栏目，只截取按卡号的栏目。
  const area=html.split("js-area_cardqa")[1] ?? "";
  for(const part of area.split('<div class="resultItem">').slice(1)) {
    const code=plain(part.match(/class="qaTit">([\s\S]*?)<\/dd>/)?.[1] || "").split(/\s/)[0];
    if(!valid.test(code)) continue;
    const id=Number(part.match(/class="qaNum">Q<span>(\d+)<\/span>/)?.[1]);
    const date=plain(part.match(/class="qaDate">([\s\S]*?)<\/dd>/)?.[1] || "");
    const question=plain(part.match(/class="questions">[\s\S]*?<dd>([\s\S]*?)<\/dd>/)?.[1] || "");
    const answer=plain(part.match(/class="answer">[\s\S]*?<dd>([\s\S]*?)<\/dd>/)?.[1] || "");
    if(!code || !id || !question || !answer) continue;
    const list=entries.get(code) ?? [];
    if(!list.some(q=>q.id===id)) list.push({id,date,question,answer});
    entries.set(code,list);
  }
  return entries;
}
