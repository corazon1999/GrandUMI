import { UI_BASE_PATH } from "@/lib/uiRelease";
import { cardNumber, empty, readTranslation, readVisionResult, type Translation } from "./model";
import { visionPrompt } from "./vision";
import { detectPlate, detectCounter, createCanvas } from "./background";
import { recognizeNumber } from "./recognition";

export interface Draft {
  source: HTMLImageElement;
  file: string;
  code: string;
  text: Translation;
  hasCounter: boolean;
  counter: boolean;
  top: number;
  margin: number;
  note: string;
  review: boolean;
  original?: string;
  counterValue?: number;
}

const cacheKey = (code: string) => "grandumi:card-translation:1:" + code;
export function saveTranslation(draft: Draft) {
  if (!cardNumber(draft.code) || !draft.text.name.trim()) throw new Error("请先补全卡号和卡名。");
  try {
    localStorage.setItem(cacheKey(cardNumber(draft.code)), JSON.stringify({ ...draft.text, counter: draft.counter, counterValue: draft.counterValue }));
  } catch { throw new Error("本机存储不可用，请直接导出图片。"); }
}

export function restoreTranslation(value: string) {
  const code = cardNumber(value);
  if (!code) throw new Error("请先输入完整卡号，如 EB06-036。");
  let saved;
  try { saved = localStorage.getItem(cacheKey(code)); }
  catch { throw new Error("无法读取本机存储，请检查浏览器设置。"); }
  if (!saved) throw new Error("本机没有保存此卡号的译稿。");
  try {
    const data = JSON.parse(saved);
    const text = readTranslation(data);
    const n = data.counterValue;
    const counterValue = Number.isSafeInteger(n) && n > 0 && n <= 99999 ? n : undefined;
    return { code, text, counterValue, counter: !!counterValue || data.counter === true,
      note: "已载入本机校对稿", review: false, original: undefined };
  } catch { throw new Error("本机译稿格式有误，已保留当前内容。"); }
}

export async function reloadText(value: string) {
  const code = cardNumber(value);
  if (!code) throw new Error("请输入完整卡号，如 EB06-036。");
  try {
    const response = await fetch(UI_BASE_PATH + "/api/card-reference?lang=zh-CN&kind=text&number=" + encodeURIComponent(code),
      { signal: AbortSignal.timeout(9000) });
    if (response.status === 400) throw new Error("卡库暂未收录，请直接填写译文。");
    if (!response.ok) throw new Error();
    const data = await response.json();
    const effect = [data.effect, data.trigger && "【触发】" + data.trigger].filter(Boolean).join("\n");
    const text = readTranslation({ ...data, effect, traits: data.traits.replace(/[,，]/g, "/") });
    const review = data.type !== "角色" || !!data.trigger;
    const n = Number(data.counter);
    const counterValue = !review && Number.isSafeInteger(n) && n > 0 && n <= 99999 ? n : undefined;
    return { text, code, original: undefined, counterValue, counter: !!counterValue,
      note: review ? "已载入卡文，当前模板仅适配无触发栏的标准角色卡。" : "已匹配 GrandUMI 中文卡库", review };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("卡库暂未收录")) throw error;
    throw new Error("暂时无法读取卡库，请重试或手动编辑。");
  }
}

export async function loadCard(file?: File, fromImage = false): Promise<Draft> {
  if (file && (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 12 * 1024 * 1024))
    throw new Error("请导入 12 MB 以内的 JPG、PNG 或 WebP 图片。");
  const source = new Image();
  const url = file ? URL.createObjectURL(file) : UI_BASE_PATH + "/card-translator/sample.jpg";
  try {
    source.src = url;
    await source.decode();
  } catch { throw new Error("图片读取失败，请重新选择卡图。"); }
  finally { if (file) URL.revokeObjectURL(url); }
  const { naturalWidth: w, naturalHeight: h } = source;
  if (w / h < .66 || w / h > .78 || w * h > 16000000)
    throw new Error("请使用不超过 1600 万像素的竖版完整卡图，去除截图四周的留白。");
  const detected = recognizeNumber(source);
  const fromName = file ? cardNumber(file.name) : "";
  const code = fromImage ? detected : fromName || detected;
  const hasCounter = detectCounter(source);
  const mismatch = !fromImage && !!fromName && !!detected && fromName !== detected;
  return {
    source, file: file?.name || "", code, top: detectPlate(source), margin: 5, hasCounter, counter: hasCounter,
    text: empty, review: mismatch,
    note: mismatch ? "图上疑似 " + detected + "，请核对文件名中的卡号。" :
      hasCounter ? "已汉化反击栏，留空可保留原图数值。" : "已清除原文，请填写中文卡名和卡文。",
  };
}

export interface VisionConfig { provider: "codex" | "custom"; endpoint: string; model: string; key: string }

async function readWithCodex(source: HTMLImageElement, signal: AbortSignal) {
  // 重编码清除截图的附加元数据，保留原始细节与宽高比。
  const scale = Math.min(1, 1600 / source.naturalHeight);
  const canvas = createCanvas(Math.round(source.naturalWidth * scale), Math.round(source.naturalHeight * scale));
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("生成读图文件失败，请重新导入图片。");
  let response: Response;
  try {
    response = await fetch("http://127.0.0.1:17863/translate", {
      method: "POST", body: blob, signal, redirect: "error", credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "X-GrandUMI-Vision": "1" },
    });
  } catch {
    throw new Error("未连上本机 Codex。请双击项目中的「启动卡图翻译.cmd」，允许浏览器访问本地网络后重试。");
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "本机视觉翻译暂时不可用。");
  return data;
}

// 请求由使用者显式发起并直达指定的视觉模型。密钥不进入站内接口或本地存储。
async function readWithCustom(source: HTMLImageElement, config: VisionConfig, signal: AbortSignal) {
  let url: URL;
  try { url = new URL(config.endpoint.trim()); }
  catch { throw new Error("接口地址格式有误，请填写完整地址。"); }
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === "https:" || (url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname))))
    throw new Error("请填写可信的 HTTPS 接口地址，本机服务也支持 HTTP。");
  if (!config.model.trim()) throw new Error("请填写支持图片输入的模型名称。");
  const canvas = createCanvas(990, 1384);
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  const response = await fetch(url, {
    method: "POST", signal, redirect: "error", credentials: "omit", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json", ...(config.key ? { Authorization: "Bearer " + config.key.trim() } : {}) },
    body: JSON.stringify({ model: config.model.trim(), messages: [
      { role: "user", content: [{ type: "text", text: visionPrompt }, { type: "image_url", image_url: { url: canvas.toDataURL("image/jpeg", .94) } }] },
    ] }),
  });
  if (!response.ok) throw new Error("图片翻译失败（" + response.status + "），请检查模型和接口权限。");
  const raw = (await response.json()).choices?.[0]?.message?.content;
  if (typeof raw !== "string") throw new Error("模型没有返回可读取的译文。");
  return JSON.parse(raw.replace(/^\s*\x60{3}(?:json)?|\x60{3}\s*$/gi, "").trim());
}

export async function visionTranslate(draft: Draft, config: VisionConfig, signal: AbortSignal) {
  const codex = config.provider === "codex";
  const data = codex ? await readWithCodex(draft.source, signal) : await readWithCustom(draft.source, config, signal);
  const { code, text, original, counter, warning } = readVisionResult(data, codex);
  const mismatch = draft.code && code && draft.code !== code;
  const note = warning ? "原文与译文的数字可能不符，请核对。" : mismatch ? "卡号与初次识别不符，请核对原图。" :
    (codex ? "Codex" : "视觉模型") + " 已从原图翻译" + (counter ? " · 反击 +" + counter : "");
  return { code: code || draft.code, text, original, counterValue: counter || undefined,
    counter: counter === undefined ? draft.counter : counter > 0, note, review: !!mismatch || warning };
}
