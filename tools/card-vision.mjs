// 仅接收标准卡图。网页无法指定提示词、文件路径、程序、命令行参数或模型配置。
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, unlink, rmdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { visionPrompt, visionSchema } from "../opcgpro-web/src/app/card-translator/vision.ts";
import { readVisionResult } from "../opcgpro-web/src/app/card-translator/model.ts";

const address = "127.0.0.1";
const port = 17863;
const maxBytes = 6 * 1024 * 1024;

async function translate(image, signal) {
  const root = process.env.GRANDUMI_VISION_TEMP;
  if (!root || resolve(root).toLowerCase() !== "e:\\grandumi-temp\\cardvision") throw new Error("临时目录配置无效");
  const work = await mkdtemp(join(root, "read-"));
  const input = join(work, "source.png"), schema = join(work, "schema.json"), output = join(work, "result.json");
  try {
    await writeFile(input, image);
    await writeFile(schema, JSON.stringify(visionSchema));
    signal.throwIfAborted();
    await new Promise((done, reject) => {
      const child = spawn(process.env.GRANDUMI_VISION_EXE, [
        "exec", "--ephemeral", "--ignore-user-config", "--skip-git-repo-check",
        "--sandbox", "read-only", "--disable", "apps", "--disable", "shell_tool",
        "--disable", "in_app_browser", "-c", 'web_search="disabled"', "-c", 'model_reasoning_effort="low"',
        "--output-schema", schema, "--output-last-message", output, "--image", input, "-",
      ], { cwd: work, windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
      const stop = () => child.kill();
      signal.addEventListener("abort", stop, { once: true });
      child.once("error", reject);
      child.once("close", code => {
        signal.removeEventListener("abort", stop);
        if (code === 0) done();
        else reject(new Error("视觉模型未能完成读图"));
      });
      child.stdin.on("error", stop);
      child.stdin.end(visionPrompt);
    });
    const { text, original, counter, code } = readVisionResult(JSON.parse(await readFile(output, "utf8")), true);
    return { ...text, code, original, counter };
  } finally {
    for (const file of [input, schema, output]) await unlink(file).catch(() => {});
    await rmdir(work).catch(() => {});
  }
}

function validCard(image) {
  if (image.length < 45 || image.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      image.toString("ascii", 12, 16) !== "IHDR") return false;
  const w = image.readUInt32BE(16), h = image.readUInt32BE(20);
  return w >= 300 && h <= 2000 && w / h >= .66 && w / h <= .78;
}

export function createReader(recognize = translate, dev = false) {
  const origins = new Set(["https://test.grand-umi.com"]);
  if (dev) {
    for (const host of ["127.0.0.1", "localhost"]) for (const p of [3000, 3317]) origins.add("http://" + host + ":" + p);
  }
  let active = false;
  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    const reply = (status, body) => {
      if (!res.destroyed) res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    };
    if (req.headers.host !== address + ":" + port) return reply(403, {});
    if (!origin && req.method === "GET" && req.url === "/health") return reply(200, { service: "grandumi-card-vision", dev });
    if (!origins.has(origin) || req.url !== "/translate") return reply(403, {});
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-GrandUMI-Vision");
      res.setHeader("Access-Control-Allow-Private-Network", "true");
      return reply(204, {});
    }
    if (req.method !== "POST" || req.headers["x-grandumi-vision"] !== "1" || req.headers["content-type"] !== "image/png")
      return reply(400, { error: "请通过卡图翻译页面提交 PNG 图片。" });
    const length = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(length) || length <= 0 || length > maxBytes)
      return reply(413, { error: "卡图过大或为空。" });
    if (active) return reply(429, { error: "本机正在处理另一张卡图，请稍后重试。" });
    active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 110000);
    res.on("close", () => controller.abort());
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const png = Buffer.concat(chunks);
      if (!validCard(png)) return reply(400, { error: "请使用完整的竖版卡图。" });
      reply(200, await recognize(png, controller.signal));
    } catch {
      reply(502, { error: controller.signal.aborted ? "读图超时，请稍后重试。" : "本机读图失败，请检查 Codex 登录、额度和卡图清晰度。" });
    } finally {
      clearTimeout(timeout);
      active = false;
    }
  });
  server.requestTimeout = 12000;
  server.headersTimeout = 8000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createReader(translate, process.argv.includes("--dev")).listen(port, address);
}
