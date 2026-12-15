"use client";

import { useMemo, useRef, useState } from "react";
import { GitFork, X } from "lucide-react";
import { useGamePortrait } from "@/components/ui/ResponsiveScope";
import { GameRequest } from "@/net/GameRequest";
import { studyRequest } from "@/net/study";
import type { PracticeSnapshot } from "@/types/net";
import { practiceRows } from "./practiceTree";
import styles from "./PracticeTree.module.css";

const button = "min-h-11 rounded border border-white/20 px-2.5 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-45";

export default function PracticeControls({ practice, disabled, onExit }: {
  practice: PracticeSnapshot;
  disabled: boolean;
  onExit: () => void;
}) {
  const portrait = useGamePortrait();
  const [expanded, setExpanded] = useState(false);
  const [stepInput, setStepInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [showCoach, setShowCoach] = useState(false);
  const [notice, setNotice] = useState("");
  async function save() {
    if (!window.confirm("仅保存当前线路，将替换本账号上一次存档。规则或引擎更新后可能无法恢复。")) return;
    setSaving(true);
    try {
      await studyRequest({operation:"save",revision:practice.revision});
      setNotice("已保存第 "+practice.step+" 步，可从大厅的双控练习继续");
    } catch (e) { setNotice((e as Error).message); }
    finally { setSaving(false); }
  }
  const selectedStep = Number(stepInput);
  const canRewind = stepInput !== "" && Number.isInteger(selectedStep) &&
    selectedStep >= 0 && selectedStep < practice.step;

  if (portrait && !expanded) {
    return (
      <button type="button" data-solo-tools className={button + " fixed z-[120] bg-slate-900"}
        aria-expanded={false} onClick={() => setExpanded(true)}>练习</button>
    );
  }

  return (
    <aside
      aria-label="单人练习"
      className="fixed z-[120] flex flex-wrap items-center gap-1 rounded-lg border border-white/20 bg-[#221a2c]/95 p-1.5 text-white shadow-lg"
      style={{
        top: "calc(.5rem + var(--layout-safe-top, 0px))",
        left: "calc(.5rem + var(--layout-safe-left, 0px))",
        maxWidth: "calc(100% - 1rem - var(--layout-safe-left, 0px) - var(--layout-safe-right, 0px))",
      }}
    >
      {portrait && <button type="button" className={button} onClick={() => setExpanded(false)}>收起</button>}
      {([0, 1] as const).map((seat) => (
        <button
          key={seat}
          type="button"
          aria-pressed={practice.seat === seat}
          className={button + " aria-pressed:bg-violet-700"}
          disabled={disabled}
          onClick={() => GameRequest.practiceControl("seat", seat)}
        >
          {seat === 0 ? "一号位" : "二号位"}
        </button>
      ))}
      <span className="px-1 text-xs tabular-nums" aria-live="polite">第 {practice.step} 步</span>
      <button
        type="button"
        className={button}
        disabled={disabled || practice.step === 0}
        onClick={() => GameRequest.practiceControl("rewind", practice.step - 1)}
      >
        上一步
      </button>
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled && canRewind && GameRequest.practiceControl("rewind", selectedStep)) setStepInput("");
        }}
      >
        <input
          className="h-11 w-16 rounded border border-white/30 bg-black/20 px-2 text-sm"
          type="number"
          min={0}
          max={Math.max(0, practice.step - 1)}
          value={stepInput}
          onChange={(event) => setStepInput(event.target.value)}
          aria-label="回溯步骤"
          placeholder="步数"
          disabled={disabled || practice.step === 0}
        />
        <button type="submit" className={button} disabled={disabled || !canRewind}>回溯</button>
      </form>
      {practice.tree && (
        <BranchTree tree={practice.tree} disabled={disabled} onSwitch={(id) => {
          if (!GameRequest.practiceControl("switchNode", id)) return false;
          setStepInput("");
          return true;
        }} />
      )}
      {practice.forkTick!=null && <span className="px-1 text-xs text-amber-200" title="暗牌已重新抽样，历史效果可能存在差异">录像模拟 · 暗牌抽样</span>}
      <button type="button" className={button+" text-amber-200"} disabled={disabled}
        onClick={()=>{
          if(showCoach && practice.analysis) setShowCoach(false);
          else if(practice.analysis || GameRequest.practiceControl("analyze",0)) setShowCoach(true);
        }}>{showCoach && practice.analysis?"收起分析":"AI 战术分析"}</button>
      {showCoach && practice.analysis && <section aria-label="战术分析"
        className="absolute left-0 top-full mt-2 grid max-h-[62dvh] w-[min(390px,88vw)] gap-2 overflow-auto rounded-xl border border-white/20 bg-slate-950/95 p-3 text-sm shadow-xl">
        <div className="flex items-center justify-between"><b className="text-amber-200">AI 战术分析 · {practice.seat+1} 号位</b>
          <button className={button} onClick={()=>setShowCoach(false)}>关闭</button></div>
        <p className="text-xs text-slate-300">陪练模型按当前可见信息比较合法走法。仅评估这一步，效果与对手应对会改变结果。试走后可回溯比较。</p>
        {!!practice.trials?.length && <div className="grid gap-1 rounded-lg bg-teal-200/10 p-2">
          <b className="text-xs text-teal-200">当前座位试走对照 · 仅计当前步骤</b>
          {practice.trials.map(t=><button key={t.node} className="grid min-h-11 text-left text-xs" disabled={disabled}
            onClick={()=>{if(GameRequest.practiceControl("switchNode",t.node)) setShowCoach(false);}}>
            <b>{t.title} ↗</b><span>{t.changes}</span></button>)}
        </div>}
        {practice.analysis.map((line,i)=><button key={i} disabled={disabled}
          className="grid gap-1 rounded-lg border border-white/15 p-3 text-left hover:bg-white/10 first-of-type:border-amber-300/60"
          onClick={()=>{if(GameRequest.practiceControl("tryLine",i)) setShowCoach(false);}}>
          <b><span className="float-right pl-2 text-amber-200">试走 →</span>{i===0?"建议 · ":""}{line.title}</b>
          <span className="text-xs leading-5 text-slate-300">{line.reason}</span></button>)}
      </section>}
      <button type="button" disabled={disabled || saving} className={button} onClick={save}>{saving?"保存中…":"保存续局"}</button>
      {notice && <p className="max-w-52 text-xs text-white" role="status">{notice}</p>}
      <button type="button" className={button} onClick={onExit}>退出练习</button>
    </aside>
  );
}

function BranchTree({ tree, disabled, onSwitch }: {
  tree: NonNullable<PracticeSnapshot["tree"]>;
  disabled: boolean;
  onSwitch: (node: number) => boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const rows = useMemo(() => practiceRows(tree), [tree]);
  if (!rows.length) return <span className="px-2 text-xs">分支树版本不兼容，请刷新</span>;
  const routes = rows.filter(row => row.leaf).length;
  const full = rows.length >= tree.maxNodes || tree.bytes >= tree.maxBytes;
  const query = filter.trim();
  const visible = rows.filter(({ node }) => !query || node.label.includes(query) ||
    String(node.id) === query.replace(/^#/, "") || `第${node.step}步` === query);

  return (
    <>
      <button type="button" className={button + " flex items-center gap-1"} aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
          requestAnimationFrame(() => current.current?.scrollIntoView({ block: "center" }));
        }}>
        <GitFork size={15} aria-hidden />分支树 · {routes} 条{full && "（已满）"}
      </button>
      <dialog ref={dialog} className={styles.tree} aria-label="练习分支树"
        onClose={() => { setOpen(false); setFilter(""); }}>
        <header>
          <h2>练习分支树</h2>
          <span>{routes} 条路线</span>
          <button type="button" aria-label="关闭分支树" onClick={() => dialog.current?.close()}><X size={20} /></button>
        </header>
        <p>点击任意节点切换局面，继续操作就能走出新路线。退出练习后记录清空。</p>
        <div className={styles.stats}>
          <input aria-label="查找练习节点" placeholder="节点编号、动作或卡名" type="search"
            value={filter} onChange={event => setFilter(event.target.value)} />
          <span>节点 {rows.length} / {tree.maxNodes}</span>
          <span>记录 {Math.ceil(tree.bytes / 1024)} / {tree.maxBytes / 1024} KB</span>
        </div>
        {full && <p role="status">记录已满，可切换已有节点。重新开局后可尝试更多路线。</p>}
        <ol className={styles.list} aria-label="历史节点">
          {open && visible.map(({ node, level, fork, onRoute, leaf }) => (
            <li key={node.id} style={{ paddingLeft: `${Math.min(level, 5) * 1.1}rem` }}>
              <button type="button" ref={node.id === tree.current ? current : undefined}
                data-route={onRoute} data-node={node.id}
                aria-current={node.id === tree.current ? "step" : undefined}
                disabled={disabled || node.id === tree.current}
                onClick={() => { if (onSwitch(node.id)) dialog.current?.close(); }}>
                <span className={styles.node}>{fork ? "↳" : "·"} #{node.id}</span>
                <span>第 {node.step} 步</span>
                <span className={styles.label}>
                  {node.seat !== null && (node.seat === 0 ? "一号位 · " : "二号位 · ")}{node.label}
                  {node.terminal && "（终局）"}
                </span>
                <small>
                  {fork && `从 #${node.parent} 分出　`}
                  {node.id === tree.current ? "当前" : leaf ? "末步" : "切换"}
                </small>
              </button>
            </li>
          ))}
          {open && !visible.length && <li>没有符合条件的节点</li>}
        </ol>
      </dialog>
    </>
  );
}
