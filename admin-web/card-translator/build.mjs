import { build } from "esbuild";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// 仅在构建时读取仓库的卡集和字体。运行包不访问玩家站或其数据接口。
const web = process.argv[2];
const read = path => readFileSync(join(web, path), "utf8");
await build({
  entryPoints: ["studio-entry.tsx"], outfile: "dist/studio.js", format: "esm",
  bundle: true, minify: true, target: "es2022", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const faces = read("src/app/stitch-fonts.css").match(/@font-face\s*\{[^}]*\}/g)
  .filter(rule => rule.includes("'Noto Sans SC'") && /font-weight: (400|500|700|900);/.test(rule));
if (!faces.length) throw new Error("缺少制图所需的中文字体。");
const css = readFileSync("dist/studio.css", "utf8");
writeFileSync("dist/studio.css", faces.join("\n").replaceAll("/fonts/", "./fonts/") + "\n" + css);

const effects = JSON.parse(read("src/data/cardEffects.zh-CN.json"));
const cards = {};
for (const file of readdirSync(join(web, "public/data")).sort()) {
  if (!file.endsWith(".json") || file.startsWith("_") || ["allCards.json","imageManifest.json"].includes(file)) continue;
  const rows = JSON.parse(read("public/data/" + file));
  if (!Array.isArray(rows)) continue;
  for (const { number, name, type, counter, keyWords, trigger } of rows) {
    cards[number] = { name, type, counter, traits: keyWords || "", effect: effects[number] || "",
      trigger: (trigger || "").replace(/^【触发】\s*/, "").trim() };
  }
}
writeFileSync("dist/cards.json", JSON.stringify(cards));
