import { lookup } from "@/lib/publicCards";
import StudyShell from "@/components/study/StudyShell";
import { Lobby, FirstHand, Pair } from "@/components/study/Visits";
import Training from "@/components/study/Training";

export const metadata = { title:"公开大厅 · 决策训练 | GrandUMI", description:"试一手、比较构筑、练习攻防。访客无需登录即可答题。" };
function reference(code:string) {
  const c = lookup(code);
  return c && {code:c.number, name:c.name, art:c.arts[0], cost:c.cost, property:c.property, type:c.type, power:Number(c.power)};
}
export default async function StudyPage({searchParams}:{searchParams:Promise<Record<string,string>>}) {
  const p = await searchParams;
  const tab = p.id ? "train" : ["train","author","pair","first"].includes(p.tab) ? p.tab : "lobby";
  const leader = reference(String(p.leader || ""));
  const opponent = reference(String(p.opponent || ""));
  const cards = ["OP14-039","OP14-028","OP14-032","OP14-033","OP14-119"].map(code=>reference(code)!);
  return <StudyShell section={tab}>
    {tab==="first" ? <FirstHand cards={cards}/> :
      tab==="pair" && leader?.type==="领航" && opponent?.type==="领航" ? <Pair key={leader.code+opponent.code} leader={leader} opponent={opponent}/> :
      tab==="train" || tab==="author" ? <Training key={JSON.stringify(p)} author={tab==="author"} id={p.id} power={Number(p.power)} attack={Number(p.attack)} next={Number(p.next)}/> :
      <Lobby cards={cards}/>}
  </StudyShell>;
}
