"use client";

import { useRouter } from "next/navigation";
import { useNetStore, type SelectedDeck } from "@/store/netStore";
import { draftKey, onlyInMemory } from "@/data/deckDraft";

export type PracticePlan = {deck:SelectedDeck; opponent?:SelectedDeck; goFirst?:boolean};
type Transfer = {owner:string; expires:number; plan:PracticePlan};
let pending: Transfer | undefined;
type ReplayPlan = {replayId:string; tick:number; turn:number; phase:string};
let fork: ReplayPlan | undefined;
export function takeReplayPlan() {
  const value = fork;
  fork = undefined;
  return value;
}
export function ReplayLink({plan,className}:{plan:ReplayPlan;className:string}) {
  const router = useRouter();
  return <button type="button" className={className} onClick={()=>{
    fork=plan;
    router.push("/home?view=lobby&mode=practice&fork=1");
  }}>从此处模拟续局 →</button>;
}

// 仅在当前标签页内传递一次，私人牌表不进地址、不落盘、不替换原来的组卡草稿。
export function takePlan() {
  const value = pending;
  pending = undefined;
  if (!value || value.expires < Date.now()) return;
  if (value.owner && useNetStore.getState().account !== value.owner) return;
  return value.plan;
}

export function makeDeck(leader:string, name:string, cards:string[], leaderName=leader, sprite?:string): SelectedDeck {
  return { leader, name, leaderName, leaderSprite:sprite || "/cards/"+leader.split("-")[0].toLowerCase()+"/"+leader+".png",
    cards:[leader,...cards].join("\n") };
}

export default function PracticeLink({plan,children,className}:{
  plan:PracticePlan; children:React.ReactNode; className:string;
}) {
  const router = useRouter();
  return <button type="button" className={className} onClick={()=>{
    const {loggedIn,account} = useNetStore.getState();
    const owner = loggedIn ? account : "";
    if (onlyInMemory(draftKey(owner)) && !confirm("本机暂存失败，离开组卡可能丢失草稿。仍要前往练习吗？")) return;
    pending = { owner, plan, expires: Date.now()+600000 };
    router.push("/home?view=lobby&mode=practice&plan=1");
  }}>{children}</button>;
}
