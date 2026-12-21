import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, CircleAlert, Download, FileImage, FolderOpen, Languages, Maximize2, RotateCcw, Save, Search, SlidersHorizontal, Sparkles, Upload, X } from "lucide-react";
import { boldRuns, changeEffect, counterNumber, defaults, toggleBold, type Translation } from "./model";
import { detectPlate, HEIGHT, makeBackground, WIDTH } from "./background";
import { loadCard, reloadText, restoreTranslation, saveTranslation, visionTranslate, type Draft, type VisionConfig } from "./translate";
import { prepareFonts, renderCard } from "./render";
import { exportImages, type Format } from "./export";
import s from "./studio.module.css";

const tabs = [["译文", Languages], ["排版", SlidersHorizontal], ["图片翻译", Sparkles]] as const;
const limit = 12;
const keywords = ["登场时", "攻击时", "启动主要", "每回合1次", "速攻", "阻挡者"];

function Slider({ title, value, min, max, change }: {
  title: string; value: number; min: number; max: number; change: (value: number) => void;
}) {
  return <label className={s.slider}>{title}<span>{value}</span>
    <input aria-label={title} type="range" min={min} max={max} value={value} onChange={e => change(e.target.valueAsNumber)}/>
  </label>;
}

function EffectEditor({ text, edit, warn }: {
  text: Translation; edit: (value: Translation) => void; warn: (message: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const [[start, end], select] = useState([0, 0]);
  const active = !!text.bold && start < end && !text.bold.slice(start, end).includes("0");
  function syncScroll() {
    if (marks.current && field.current) marks.current.scrollTop = field.current.scrollTop;
  }
  useLayoutEffect(syncScroll, [text]);

  function toggle() {
    const input = field.current!;
    const { selectionStart, selectionEnd } = input;
    input.focus();
    if (selectionStart === selectionEnd) return warn("请先在效果文字中选中要加粗的字句。");
    edit(toggleBold(text, selectionStart, selectionEnd));
  }
  function insertKeyword(word: string) {
    const input = field.current!;
    const { selectionStart: start, selectionEnd: end } = input;
    const token = "【" + word + "】";
    const next = text.effect.slice(0, start) + token + text.effect.slice(end);
    if (next.length > input.maxLength) return warn("效果文字已达长度上限。");
    const caret = start + token.length;
    edit(changeEffect(text, next, caret));
    input.focus();
    requestAnimationFrame(() => input.setSelectionRange(caret, caret));
  }
  return <>
    <div className={s.keywords} aria-label="插入关键词">
      {keywords.map(word => <button key={word} type="button" onClick={() => insertKeyword(word)}>{word}</button>)}
    </div>
    <div className={s.formatting}>
      <button type="button" aria-pressed={active} aria-keyshortcuts="Control+b Meta+b"
        title="选中文字后点击加粗，再次点击取消" onMouseDown={e => e.preventDefault()} onClick={toggle}>
        <b aria-hidden="true">B</b>加粗
      </button>
      <small>选中文字后按 Ctrl+B</small>
      <button type="button" disabled={!text.bold} onClick={() => edit({ ...text, bold: undefined })}>清除加粗</button>
    </div>
    <div className={s.editor}>
      <textarea ref={field} id="effect-text" rows={5} maxLength={1200}
        placeholder="输入译文，点击上方关键词插入标签" value={text.effect}
        onChange={e => edit(changeEffect(text, e.target.value, e.target.selectionEnd))}
        onSelect={e => select([e.currentTarget.selectionStart, e.currentTarget.selectionEnd])}
        onScroll={syncScroll} onKeyDown={e => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!e.repeat) toggle();
          }
        }}/>
      {text.bold && <div ref={marks} className={s.marks} aria-hidden="true">
        {boldRuns(text.effect, text.bold).map((run, i) => run.bold ? <span key={i}>{run.text}</span> : run.text)}
        {text.effect.endsWith("\n") && "\n"}
      </div>}
    </div>
  </>;
}

export default function Studio({ account, checkAccess }: { account: string; checkAccess: () => Promise<void> }) {
  const [queue, setQueue] = useState<Draft[]>([]);
  const [index, setIndex] = useState(0);
  const draft = queue[index];
  const [tab, setTab] = useState(0);
  const [layout, setLayout] = useState(defaults);
  const [format, setFormat] = useState<Format>("png");
  const [vision, setVision] = useState(false);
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
  const hasCounter = draft?.hasCounter, counterValue = draft?.counterValue, margin = draft?.margin;
  const replaceValue = !!counterValue;
  const background = useMemo(() => source && makeBackground(source, top, counter && hasCounter, replaceValue, margin),
    [source, top, counter, hasCounter, replaceValue, margin]);
  useEffect(() => {
    let active = true;
    setVision(new URLSearchParams(window.location.search).get("vision") === "1");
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
    prepareFonts(text, layout).then(() => {
      if (active) setResult(renderCard(canvas, background, draft, layout));
    });
    return () => { active = false; };
  }, [background, draft, text, layout]);

  const run = useCallback(async (message: string, task: () => Promise<void>) => {
    setWarning("");
    setBusy(message);
    try { await checkAccess(); await task(); }
    catch (error) {
      setWarning(error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
        ? error.message : "操作失败，请检查图片格式或重试。");
    } finally { setBusy(""); }
  }, [checkAccess]);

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
    void run("正在清除原文并准备卡图…", async () => {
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
  function edit(value: Translation) {
    update({ text: value, note: "已编辑，请核对中文预览。", review: false });
  }
  function loadText(saved: boolean) {
    void run(saved ? "正在读取译稿…" : "正在查库…", async () => {
      const fields = saved ? restoreTranslation(account, draft.code) : await reloadText(draft.code);
      if ((text.name || text.traits || text.effect || counterValue) &&
        !window.confirm("将替换当前卡名、特征、效果和反击值，继续载入吗？")) return;
      update(fields);
    });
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
    <main className={s.scroll} data-no-i18n>
      <div className={s.page}>
        <div className={s.toolbar}>
          <h1><Languages size={26}/>卡图翻译</h1>
          <div className={s.actions}>
            <input type="file" aria-label="选择卡图" hidden multiple ref={input} accept="image/jpeg,image/png,image/webp" onChange={e => {
              importFiles(Array.from(e.target.files || [])); e.target.value = "";
            }}/>
            <button className={s.importButton} disabled={!!busy} onClick={() => input.current?.click()}><Upload size={17}/>导入卡图</button>
            {vision && <>
              <input type="file" aria-label="选择新卡并翻译" hidden multiple ref={visionInput} accept="image/jpeg,image/png,image/webp" onChange={e => {
                importFiles(Array.from(e.target.files || []), true); e.target.value = "";
              }}/>
              <button className={s.vision} disabled={!!busy || !configured} onClick={() => visionInput.current?.click()}><Sparkles size={17}/>导入并翻译</button>
            </>}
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
          {queue.length > 1 && <div className={s.queue}>
            {queue.map((item, i) => <div key={i} className={s.item}>
              <button aria-pressed={index === i} disabled={!!busy} onClick={() => { setIndex(i); setWarning(""); }}>{item.code || "卡图 " + (i + 1)}</button>
              <button aria-label={"移除第" + (i + 1) + "张"} disabled={!!busy} onClick={() => {
                setIndex(index > i ? index - 1 : Math.min(index, queue.length - 2));
                setQueue(queue.filter((_, j) => i !== j));
              }}><X size={15}/></button>
            </div>)}
            <button className={s.primary} disabled={!!busy} onClick={() => run("正在打包卡图…", () => exportImages(queue, layout, format))}>
              <Download size={15}/>全部导出 ZIP
            </button>
          </div>}
          <div className={s.workspace}>
            <div className={s.comparison}>
              <div className={s.pair}>
                {[original, translated].map((ref, i) => <figure key={i}>
                  <figcaption><span>{i ? "中文预览" : "日文原图"}</span>
                    <small>{i ? WIDTH + " × " + HEIGHT : source.naturalWidth + " × " + source.naturalHeight}</small>
                  </figcaption>
                  <button className={s.art} aria-label={i ? "放大中文卡图" : "放大原图"} onClick={() => showLarge(ref.current)}>
                    <canvas ref={ref} width={WIDTH} height={HEIGHT}/>
                    <Maximize2 size={29}/>
                  </button>
                  {i === 0 && <ArrowRight className={s.arrow} size={20}/>}
                </figure>)}
              </div>
              <button className={s.drop} disabled={!!busy} onClick={() => input.current?.click()}>
                <FileImage size={18}/>拖入、粘贴或点击导入卡图，最多 12 张
              </button>
            </div>
            <aside className={s.panel}>
              <div className={s.tabs}>
                {tabs.slice(0, vision ? 3 : 2).map(([label, Icon], i) => <button key={label} aria-pressed={tab === i} onClick={() => setTab(i)}>
                  <Icon size={16}/>{label}
                </button>)}
              </div>
              <fieldset disabled={!!busy} className={s.form}>
                {tab === 0 ? <>
                  {vision && <div className={s.reader}>
                    <button className={s.vision} disabled={!configured} onClick={translate}>
                      <Sparkles size={16}/>{text.name ? "从原图重新翻译" : "从原图翻译"}
                    </button>
                    <small>{config.provider === "codex" ? "使用本机登录的 Codex，图片会发送给模型并消耗额度。" : "将卡图发送至自定义接口。"}翻译时跳过卡库和本机译文。</small>
                  </div>}
                  <form onSubmit={e => { e.preventDefault(); loadText(false); }}>
                    <label htmlFor="card-code">卡号</label>
                    <div className={s.inline}>
                      <input id="card-code" value={draft.code} placeholder="例如 EB06-036" maxLength={16}
                        onChange={e => update({ code: e.target.value.toUpperCase(), review: true, note: "卡号用于保存译稿和导出命名。" })}/>
                      <button type="button" disabled={!draft.code} onClick={() => loadText(true)}><FolderOpen size={15}/>载入译稿</button>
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
                  <div className={s.names}>
                    <label>卡名<input maxLength={80} placeholder="输入中文卡名" value={text.name} onChange={e => edit({ ...text, name: e.target.value })}/></label>
                    <label>反击值<input inputMode="numeric" list="counter-values" placeholder={hasCounter ? "沿用原值" : "无"} value={counterValue ?? ""}
                      onChange={e => {
                        try {
                          const value = counterNumber(e.target.value);
                          update({ counterValue: value, counter: hasCounter || !!value, review: false,
                            note: value ? "反击 +" + value + "，留空可还原。" : "已恢复原图反击值。" });
                        } catch (error) { setWarning((error as Error).message); }
                      }}/></label>
                    <datalist id="counter-values"><option value="1000"/><option value="2000"/></datalist>
                  </div>
                  <label>特征<input maxLength={120} value={text.traits} placeholder="用 / 分隔特征" onChange={e => edit({ ...text, traits: e.target.value })}/></label>
                  <div className={s.effects}>
                    <div className={s.inline}>
                      <label htmlFor="effect-text">效果文字</label>
                      <small>{result && text.effect ? result.size + " px · " + result.lines + " 行" : "回车换行，使用【】标记关键词"}</small>
                    </div>
                    <EffectEditor key={index} text={text} edit={edit} warn={setWarning}/>
                  </div>
                  <div className={s.inline}>
                    <small>{vision ? "译稿仅保存在当前浏览器" : "本地制图 · 卡图不会上传"}</small>
                    <button disabled={!draft.code || !text.name.trim()} onClick={() => run("正在保存…", async () => {
                      saveTranslation(account, draft); update({ note: "已保存到本机，可按卡号载入译稿。", review: false });
                    })}><Save size={15}/>保存译文</button>
                  </div>
                </> : tab === 1 ? <>
                  <div className={s.sliders}>
                    <Slider title="效果框上沿" min={418} max={730} value={top} change={v => update({ top: v })}/>
                    <Slider title="去字边距" min={2} max={8} value={margin} change={v => update({ margin: v })}/>
                    <Slider title="正文上下偏移" min={-22} max={50} value={layout.offset} change={offset => setLayout({ ...layout, offset })}/>
                    <Slider title="正文字号上限" min={20} max={46} value={layout.size} change={size => setLayout({ ...layout, size, leading: Math.max(size + 6, layout.leading) })}/>
                    <Slider title="行距" min={layout.size + 6} max={78} value={layout.leading} change={leading => setLayout({ ...layout, leading })}/>
                    <Slider title="正文字距" min={0} max={6} value={layout.tracking} change={tracking => setLayout({ ...layout, tracking })}/>
                    <Slider title="白色描边" min={0} max={13} value={layout.stroke} change={stroke => setLayout({ ...layout, stroke })}/>
                    <Slider title="卡名字号" min={38} max={72} value={layout.nameSize} change={nameSize => setLayout({ ...layout, nameSize })}/>
                    <Slider title="特征字号" min={22} max={36} value={layout.traitsSize} change={traitsSize => setLayout({ ...layout, traitsSize })}/>
                  </div>
                  <label>字重<select value={layout.weight} onChange={e => setLayout({ ...layout, weight: Number(e.target.value) })}>
                    <option value={400}>常规</option><option value={500}>中等</option><option value={700}>粗体</option>
                  </select></label>
                  <label>侧边署名<input value={layout.signature} maxLength={32} placeholder="可选，保留原画师署名" onChange={e => setLayout({ ...layout, signature: e.target.value })}/></label>
                  {hasCounter && <label><input type="checkbox" checked={counter}
                    onChange={e => update({ counter: e.target.checked, counterValue: undefined })}/> 汉化左侧反击栏</label>}
                  <small>效果框上沿、去字边距和反击栏仅作用于当前卡图，其余排版应用于整个队列。</small>
                  <button onClick={() => { setLayout(defaults); update({ top: detectPlate(source), margin: 5 }); }}><RotateCcw size={16}/>恢复默认排版</button>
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
            {draft.file && <button disabled={!!busy || queue.length >= limit} onClick={() => run("正在载入样例…", async () => {
              const sample = await loadCard(); setIndex(0); setQueue([sample, ...queue.filter(d => d.file)]);
            })}>查看样例</button>}
          </div>
        </>}
      </div>
    </main>
    {drag && <div className={s.drag}>松开鼠标导入卡图</div>}
    <dialog ref={zoom} aria-label="卡图大图" className={s.zoom} onClick={() => zoom.current?.close()}>
      <button aria-label="关闭大图" autoFocus><X/></button><canvas width={WIDTH} height={HEIGHT}/>
    </dialog>
  </div>;
}
