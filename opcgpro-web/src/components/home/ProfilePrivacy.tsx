"use client";

import { useState } from "react";
import { Contact, ShieldCheck } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/ui/SiteChrome";
import { useNetStore } from "@/store/netStore";
import { regionName, requestInsights, sortedRegions, useProfileQuery } from "@/net/profileInsights";
import type { FriendCard, Privacy } from "@/net/profileInsights";
import type { FriendInfo } from "@/types/net";

const control = "min-h-11 w-full rounded-lg border border-outline-strong bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary";
const note = "text-xs leading-5 text-on-surface-muted";

function QueryStatus({ error, retry }: { error?: string; retry: () => void }) {
  return <p role="status" className={note}>{error || "正在读取资料…"}
    {error && <button type="button" onClick={retry} className="ml-2 min-h-11 text-primary underline">重试</button>}
  </p>;
}

function PrivacyForm({ initial }: { initial: Privacy }) {
  const [invisible, setInvisible] = useState(initial.invisible);
  const [region, setRegion] = useState(initial.region);
  const [links, setLinks] = useState(initial.links.join("\n"));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const save = async () => {
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const value = await requestInsights("savePrivacy", {
        invisible, region, links: links.split("\n").map(link => link.trim()).filter(Boolean),
      });
      setLinks(value.links.join("\n"));
      setMessage("个人设置已保存");
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <fieldset disabled={saving} className="min-w-0 space-y-3" onChange={() => { setMessage(""); setError(""); }}>
      <div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 font-bold">
          <input type="checkbox" className="size-4 accent-primary" checked={invisible} onChange={e => setInvisible(e.target.checked)} />
          隐身
        </label>
        <p className={note}>好友和搜索中显示离线，从在线列表隐藏，暂停接收对战邀请。仍可私聊，参赛、对战和主动发言仍会显示身份。</p>
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-bold">国家或地区 · 选填</span>
        <select className={control} value={region} onChange={e => setRegion(e.target.value)}>
          <option value="">不公开</option>
          {sortedRegions(initial.regions).map(code => <option key={code} value={code}>{regionName(code)}</option>)}
        </select>
        <span className={note}>填写后可在对应地区的排位榜中找到你。选「不公开」可清除。</span>
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-bold">社交主页 · 选填</span>
        <textarea rows={3} spellCheck={false} className={control} value={links}
          placeholder="每行一个 HTTPS 链接，最多 3 个" onChange={e => setLinks(e.target.value)} />
        <span className={note}>仅向你授权的好友展示。支持哔哩哔哩、微博、抖音、小红书、X、Discord、YouTube、Instagram、Twitch 和 GitHub。</span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BTN_PRIMARY} onClick={save}>{saving ? "保存中…" : "保存个人设置"}</button>
        <span role="status" className={error ? "text-xs text-error" : "text-xs text-success"}>{error || message}</span>
      </div>
    </fieldset>
  );
}

function FriendSharing({ friend, card }: { friend: FriendInfo; card: FriendCard }) {
  const [mine, setMine] = useState(card.mine);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const save = async (key: keyof FriendCard["mine"], enabled: boolean) => {
    const next = { ...mine, [key]: enabled };
    setMine(next);
    setSaving(true);
    setMessage("");
    try {
      const saved = await requestInsights("saveSharing", { friend: friend.account, ...next });
      setMine(saved.mine);
      setMessage("好友权限已保存");
    } catch (e) { setMine(mine); setMessage((e as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-1 rounded-lg bg-surface-subtle p-3">
        <h3 className="font-bold">对方向我分享的资料</h3>
        <p>{card.stats
          ? `近 30 天 · ${card.stats.games} 场 · ${card.stats.wins} 胜 / ${card.stats.losses} 负`
          : "对方未分享近期战绩"}</p>
        {card.links.length === 0 && <p className={note}>暂无可见的社交主页</p>}
        {card.links.map(link => <a key={link} className="block break-all text-primary underline"
          href={link} rel="noopener noreferrer nofollow" target="_blank">{link} ↗</a>)}
      </div>
      <fieldset disabled={saving}>
        <legend className="font-bold break-all">允许「{friend.name}」查看我的</legend>
        {(["stats", "links"] as const).map(key => (
          <label key={key} className="flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-4 accent-primary" checked={mine[key]} onChange={e => save(key, e.target.checked)} />
            {key === "stats" ? "近 30 天个人战绩" : "社交主页链接"}
          </label>
        ))}
        <p className={note}>勾选后立即保存。个人战绩仅含有效公开匹配的场次和胜负，公开排位榜的赛季成绩仍可见。</p>
        <p role="status" className="mt-1 text-xs text-primary">{saving ? "保存中…" : message}</p>
      </fieldset>
    </div>
  );
}

function FriendProfile({ friend }: { friend: FriendInfo }) {
  const query = useProfileQuery("friend", { friend: friend.account });
  return query.data ? <FriendSharing friend={friend} card={query.data} /> : <QueryStatus {...query} />;
}

function PrivacyPanel() {
  const query = useProfileQuery("privacy", {});
  const friends = useNetStore(s => s.friends);
  const [account, setAccount] = useState("");
  const selected = friends.find(friend => friend.account === account);
  if (!query.data) return <QueryStatus {...query} />;
  return (
    <div className="space-y-5">
      <PrivacyForm initial={query.data} />
      <section className="space-y-3 border-t border-outline pt-4">
        <h3 className="font-bold">按好友设置权限</h3>
        <select className={control} aria-label="选择好友" value={selected?.account ?? ""} onChange={e => setAccount(e.target.value)}>
          <option value="">{friends.length ? "选择好友查看资料和权限" : "暂无好友"}</option>
          {friends.map(friend => <option key={friend.account} value={friend.account}>{friend.name} · @{friend.account}</option>)}
        </select>
        {selected && <FriendProfile key={selected.account} friend={selected} />}
      </section>
    </div>
  );
}

export default function ProfilePrivacy({ friend }: { friend?: FriendInfo }) {
  const [open, setOpen] = useState(false);
  const account = useNetStore(s => s.account);
  const title = friend ? "好友资料与权限" : "地区与好友隐私";
  return (
    <>
      <button type="button" title={title} aria-label={title} onClick={() => setOpen(true)}
        className={friend ? "flex size-11 items-center justify-center rounded-lg border border-outline text-on-surface hover:bg-surface-subtle" : BTN_SECONDARY}>
        {friend ? <Contact size={17} /> : <><ShieldCheck size={16} />{title}</>}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} size="sm" title={title} layerClassName="z-[220]">
        {open && (friend
          ? <FriendProfile key={account + ":" + friend.account} friend={friend} />
          : <PrivacyPanel key={account} />)}
      </Modal>
    </>
  );
}
