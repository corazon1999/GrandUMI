"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, CircleAlert, Download, FileImage, Languages, Maximize2, RotateCcw, Save, Search, SlidersHorizontal, Sparkles, Upload, X } from "lucide-react";
import { publicSiteActions, SiteHeader } from "@/components/home/SiteNavigation";
import { useNetStore } from "@/store/netStore";
import { defaults } from "./model";
import { detectPlate, HEIGHT, makeBackground, WIDTH } from "./background";
import { loadCard, reloadText, saveTranslation, visionTranslate, type Draft, type VisionConfig } from "./translate";
import { prepareFonts, renderCard } from "./render";
import { exportImages, type Format } from "./export";
import s from "./studio.module.css";

const tabs = [["译文", Languages], ["排版", SlidersHorizontal], ["图片翻译", Sparkles]] as const;
const limit = 12;

function Slider({ title, value, min, max, change }: {
  title: string; value: number; min: number; max: number; change: (value: number) => void;
}) {
  return <label className={s.slider}>{title}<output>{value}</output>
    <input type="range" min={min} max={max} value={value} onChange={e => change(e.target.valueAsNumber)}/>
  </label>;
}

export default function Studio() {
  const loggedIn = useNetStore(state => state.loggedIn);
  const [queue, setQueue] = useState<Draft[]>([]);
  const [index, setIndex] = useState(0);
  const draft = queue[index];
  const [tab, setTab] = useState(0);
  const [layout, setLayout] = useState(defaults);
  const [format, setFormat] = useState<Format>("png");
  const [config, setConfig] = useState<VisionConfig>({ provider: "codex", endpoint: "", model: "", key: "" });
  const [busy, setBusy] = useState("正在载入样例…");
  const [warning, setWarning] = useState("");
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof renderCard>>();
  const input = useRef<HTMLInputElement>(null);
  const visionInput = useRef<HTMLInputElement>(null);
  const original = useRef<HTMLCanvasElement>(null);
  const translated = useRef<HTMLCanvasElement>(null);
  const zoom = useRef<HTMLDialogElement>(null);
  const controller = useRef<AbortController | null>(null);

  const source = draft?.source, top = draft?.top, text = draft?.text, counter = draft?.counter;
  const background = useMemo(() => source && makeBackground(source, top, counter), [source, top, counter]);
  useEffect(() => {
    let active = true;
    loadCard().then(sample => { if (active) setQueue([sample]); })
      .catch(() => { if (active) setWarning("样例载入失败，请导入卡图。"); })
      .finally(() => { if (active) setBusy(""); });
    return () => { active = false; controller.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!source) return;
    const ctx = original.current!.getContext("2d")!;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(source, 0, 0, WIDTH, HEIGHT);
  }, [source]);
  useEffect(() => {
    if (!background || !text) return;
    let active = true;
    const canvas = translated.current!;
    setResult(undefined);
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(background, 0, 0);
    prepareFonts(text, layout).then(() => {
      if (active) setResult(renderCard(canvas, background, top, text, layout, counter));
    });
    return () => { active = false; };
  }, [background, text, top, layout, counter]);

  const run = useCallback(async (message: string, task: () => Promise<void>) => {
    setWarning("");
    setBusy(message);
    try { await task(); }
    catch (error) {
      setWarning(error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
        ? error.message : "操作失败，请检查图片、网络或模型的跨域访问设置。");
    } finally { setBusy(""); }
  }, []);

  const readCard = useCallback(async (item: Draft, target: number) => {
    const abort = new AbortController();
    controller.current = abort;
    const timer = setTimeout(() => abort.abort(), 120000);
    try {
      const fields = await visionTranslate(item, config, abort.signal);
      abort.signal.throwIfAborted();
      setQueue(items => items.map((row, i) => i === target ? { ...row, ...fields } : row));
      setTab(0);
    } catch (e) {
      if (abort.signal.aborted) throw new Error("图片翻译已取消或超时，保留原稿。");
      throw e;
    } finally { clearTimeout(timer); controller.current = null; }
  }, [config]);

  const importFiles = useCallback((files: File[], translateNow = false) => {
    if (busy || !files.length) return;
    const previous = queue.filter(item => item.file);
    if (files.length + previous.length > limit) return setWarning("最多同时处理 12 张卡图，请先移除部分卡图。");
    void run(translateNow ? "正在导入原图…" : "正在识别卡号并匹配译文…", async () => {
      const added = [];
      for (const file of files) added.push(await loadCard(file, translateNow));
      setQueue([...previous, ...added]);
      setIndex(previous.length);
      setTab(0);
      if (translateNow) {
        for (const [i, item] of added.entries()) {
          setIndex(previous.length + i);
          setBusy("正在从原图翻译并制图（" + (i + 1) + "/" + added.length + "）…");
          await readCard(item, previous.length + i);
        }
      }
    });
  }, [busy, queue, readCard, run]);

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const images = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith("image/"));
      if (images.length) { e.preventDefault(); importFiles(images); }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [importFiles]);

  function update(fields: Partial<Draft>) {
    setWarning("");
    setQueue(items => items.map((item, i) => i === index ? { ...item, ...fields } : item));
  }
  function edit(key: keyof Draft["text"], value: string) {
    update({ text: { ...text, [key]: value }, note: "已编辑，请核对中文预览。", review: false });
  }
  function showLarge(canvas: HTMLCanvasElement | null) {
    if (!canvas || !zoom.current) return;
    const ctx = zoom.current.querySelector("canvas")!.getContext("2d")!;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(canvas, 0, 0);
    zoom.current.showModal();
    zoom.current.scrollTop = 0;
  }
  function translate() {
    void run("正在从原图翻译并制图…", () => readCard(draft, index));
  }

  const configured = config.provider === "codex" || (!!config.model.trim() && !!config.endpoint.trim());
  const canExport = !!text?.name.trim() && !!result && !result.overflow && !busy;
  return <div className={s.shell} data-paper-ui onDragOver={e => {
    e.preventDefault();
    if (e.dataTransfer.types.includes("Files")) setDrag(true);
  }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
    onDrop={e => { e.preventDefault(); setDrag(false); importFiles(Array.from(e.dataTransfer.files)); }}>
    <SiteHeader guest={!loggedIn} actions={publicSiteActions} active="catalog"/>
    <main className={s.scroll} data-no-i18n>
      <div className={s.page}>
        <div className={s.toolbar}>
          <h1><Languages size={26}/>卡图翻译</h1>
          <div className={s.actions}>
            <input type="file" aria-label="选择卡图" hidden multiple ref={input} accept="image/jpeg,image/png,image/webp" onChange={e => {
              importFiles(Array.from(e.target.files || [])); e.target.value = "";
            }}/>
            <input type="file" aria-label="选择新卡并翻译" hidden multiple ref={visionInput} accept="image/jpeg,image/png,image/webp" onChange={e => {
              importFiles(Array.from(e.target.files || []), true); e.target.value = "";
            }}/>
            <button disabled={!!busy} onClick={() => input.current?.click()}><Upload size={17}/>导入卡图</button>
            <button className={s.vision} disabled={!!busy || !configured} onClick={() => visionInput.current?.click()}><Sparkles size={17}/>导入并翻译</button>
            <div className={s.export}>
              <select aria-label="导出格式" value={format} onChange={e => setFormat(e.target.value as Format)}>
                <option value="png">PNG</option><option value="jpg">JPG</option><option value="webp">WebP</option>
              </select>
              <button disabled={!canExport} onClick={() => run("正在导出…", () => exportImages([draft], layout, format, translated.current))}><Download size={17}/>导出图片</button>
            </div>
          </div>
        </div>
        {busy && <div className={s.status} role="status">{busy}
          {busy.includes("翻译并制图") && <button onClick={() => controller.current?.abort()}>取消</button>}</div>}
        {warning && <div className={s.warning} role="alert"><CircleAlert size={16}/>{warning}</div>}
        {draft && <>
          <div className={s.workspace}>
            <div className={s.comparison}>
              <div className={s.pair}>
                {[original, translated].map((ref, i) => <figure key={i}>
                  <figcaption><span>{i ? "中文预览" : "日文原图"}</span>
                    <small>{i ? WIDTH + " × " + HEIGHT : source.naturalWidth + " × " + source.naturalHeight}</small>
                  </figcaption>
                  <button className={s.art} aria-label={i ? "放大中文卡图" : "放大原图"} onClick={() => showLarge(ref.current)}>
                    <canvas ref={ref} width={WIDTH} height={HEIGHT}/>
                    {i === 1 && !text.name && !text.effect && <span className={s.pending}>{busy ? "正在处理原图…" : "等待翻译"}</span>}
                    <Maximize2 size={29}/>
                  </button>
                  {i === 0 && <ArrowRight className={s.arrow} size={20}/>}
                </figure>)}
              </div>
              <button className={s.drop} disabled={!!busy} onClick={() => input.current?.click()}>
                <FileImage size={18}/>拖入或粘贴卡图，也可点击导入多张
              </button>
            </div>
            <aside className={s.panel}>
              <div className={s.tabs}>
                {tabs.map(([label, Icon], i) => <button key={label} aria-pressed={tab === i} onClick={() => setTab(i)}>
                  <Icon size={16}/>{label}
                </button>)}
              </div>
              <fieldset disabled={!!busy} className={s.form}>
                {tab === 0 ? <>
                  <div className={s.reader}>
                    <button className={s.vision} disabled={!configured} onClick={translate}>
                      <Sparkles size={16}/>{text.name ? "从原图重新翻译" : "从原图翻译"}
                    </button>
                    <small>{config.provider === "codex" ? "使用本机登录的 Codex，图片会发送给模型并消耗额度。" : "将卡图发送至自定义接口。"}翻译时跳过卡库和本机译文。</small>
                  </div>
                  <form onSubmit={e => { e.preventDefault(); void run("正在查库…", async () => update(await reloadText(draft.code))); }}>
                    <label htmlFor="card-code">卡号</label>
                    <div className={s.inline}>
                      <input id="card-code" value={draft.code} placeholder="例如 EB06-036" maxLength={16}
                        onChange={e => update({ code: e.target.value.toUpperCase(), review: true, note: "卡号已修改，查库可替换当前译文。" })}/>
                      <button disabled={!draft.code}><Search size={15}/>查库</button>
                    </div>
                  </form>
                  <div className={draft.review ? s.warning : s.note} role="status">
                    {draft.review ? <CircleAlert size={16}/> : <CheckCircle2 size={16}/>}{draft.note}
                  </div>
                  {draft.original && <details className={s.original}>
                    <summary>核对日文原文{draft.counterValue ? " · 反击 +" + draft.counterValue : ""}</summary>
                    <p lang="ja">{draft.original}</p>
                  </details>}
                  <label>卡名<input maxLength={80} value={text.name} onChange={e => edit("name", e.target.value)}/></label>
                  <label>特征<input maxLength={120} value={text.traits} placeholder="用 / 分隔特征" onChange={e => edit("traits", e.target.value)}/></label>
                  <label>效果文字<textarea rows={6} maxLength={1200} value={text.effect} placeholder="用【】标记关键词，每个效果单独一段。"
                    onChange={e => edit("effect", e.target.value)}/></label>
                  <div className={s.inline}>
                    <small>【】生成标签，回车换行</small>
                    <button disabled={!draft.code || !text.name.trim()} onClick={() => run("正在保存…", async () => {
                      saveTranslation(draft); update({ note: "已保存到本机，下次导入同卡号时自动载入。", review: false });
                    })}><Save size={15}/>保存译文</button>
                  </div>
                </> : tab === 1 ? <>
                  <Slider title="效果框上沿" min={418} max={730} value={top} change={v => update({ top: v })}/>
                  <Slider title="正文上下偏移" min={-22} max={50} value={layout.offset} change={offset => setLayout({ ...layout, offset })}/>
                  <Slider title="正文字号上限" min={20} max={46} value={layout.size} change={size => setLayout({ ...layout, size, leading: Math.max(size + 6, layout.leading) })}/>
                  <Slider title="行距" min={layout.size + 6} max={78} value={layout.leading} change={leading => setLayout({ ...layout, leading })}/>
                  <Slider title="白色描边" min={0} max={13} value={layout.stroke} change={stroke => setLayout({ ...layout, stroke })}/>
                  <label>字重<select value={layout.weight} onChange={e => setLayout({ ...layout, weight: Number(e.target.value) })}>
                    <option value={400}>常规</option><option value={500}>中等</option><option value={700}>粗体</option>
                  </select></label>
                  <label>侧边署名<input value={layout.signature} maxLength={32} placeholder="可选，保留原画师署名" onChange={e => setLayout({ ...layout, signature: e.target.value })}/></label>
                  <label><input type="checkbox" checked={counter} onChange={e => update({ counter: e.target.checked })}/> 翻译左侧反击栏</label>
                  <small>效果框上沿和反击栏仅作用于当前图片，其余排版应用于整个队列。</small>
                  <button onClick={() => { setLayout(defaults); update({ top: detectPlate(source) }); }}><RotateCcw size={16}/>恢复默认排版</button>
                </> : <>
                  <h2>用视觉模型翻译新卡</h2>
                  <label>翻译方式<select value={config.provider} onChange={e => setConfig({ ...config, provider: e.target.value as VisionConfig["provider"] })}>
                    <option value="codex">本机 Codex</option>
                    <option value="custom">自定义视觉接口</option>
                  </select></label>
                  {config.provider === "codex" ? <>
                    <p>在这台电脑登录 Codex，双击项目根目录的「启动卡图翻译.cmd」。浏览器询问时允许本网站访问本地网络。</p>
                    <p>「导入并翻译」直接读取新卡，支持多选。「从原图翻译」可重译当前图片，成功后替换译文。</p>
                    <p>点击翻译时，本机服务会将卡图交给 Codex 视觉模型，使用当前账号额度。卡图和密钥不上传至游戏服务器。</p>
                  </> : <>
                  <p>适用于卡库未收录的卡图。请填写支持图片输入的 Chat Completions 兼容接口，需允许网页跨域访问。</p>
                  <label>完整接口地址<input type="url" value={config.endpoint} placeholder="https://…/v1/chat/completions"
                    onChange={e => setConfig({ ...config, endpoint: e.target.value, key: "" })}/></label>
                  <label>模型名称<input value={config.model} onChange={e => setConfig({ ...config, model: e.target.value })}/></label>
                  <label>接口密钥<input type="password" autoComplete="off" value={config.key} placeholder="仅在本页内存中使用"
                    onChange={e => setConfig({ ...config, key: e.target.value })}/></label>
                  <p>仅点击下方按钮时，当前卡图和密钥会直发到你填写的服务。请确认地址可信，服务商可能收费。成功后将替换当前译文。</p>
                  </>}
                  <button className={s.primary} disabled={!configured} onClick={translate}><Sparkles size={16}/>发送图片并翻译</button>
                </>}
                {result?.overflow && <div className={s.warning} role="alert">卡文超出效果框，暂不能导出，请调整排版。</div>}
              </fieldset>
            </aside>
          </div>
          <div className={s.footer}>
            <span>{draft.file || "样例 · EB06-036"}</span>
            <small>适用于标准角色卡 · 点击卡图放大校对</small>
            {result && text.effect && <small>正文 {result.size} px · {result.lines} 行</small>}
            {draft.file && <button disabled={!!busy || queue.length >= limit} onClick={() => run("正在载入样例…", async () => {
              const sample = await loadCard(); setIndex(0); setQueue([sample, ...queue.filter(d => d.file)]);
            })}>查看样例</button>}
          </div>
          {queue.length > 1 && <div className={s.queue}>
            {queue.map((item, i) => <div key={i} className={s.item}>
              <button aria-pressed={index === i} disabled={!!busy} onClick={() => { setIndex(i); setWarning(""); }}>{item.code || "未识别 " + (i + 1)}</button>
              <button aria-label={"移除第" + (i + 1) + "张"} disabled={!!busy} onClick={() => {
                setIndex(index > i ? index - 1 : Math.min(index, queue.length - 2));
                setQueue(queue.filter((_, j) => i !== j));
              }}><X size={15}/></button>
            </div>)}
            <button className={s.primary} disabled={!!busy} onClick={() => run("正在打包卡图…", () => exportImages(queue, layout, format))}>
              <Download size={15}/>全部导出 ZIP
            </button>
          </div>}
        </>}
      </div>
    </main>
    {drag && <div className={s.drag}>松开鼠标导入卡图</div>}
    <dialog ref={zoom} aria-label="卡图大图" className={s.zoom} onClick={() => zoom.current?.close()}>
      <button aria-label="关闭大图" autoFocus><X/></button><canvas width={WIDTH} height={HEIGHT}/>
    </dialog>
  </div>;
}
