import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { CATALOG_IMAGE_VARIANTS } from "../src/lib/catalogImageVariants.mjs";

// 一包一张卡。测试服从正在使用的归档和图集继承其他卡，再校验完整的新版本。
const options = Object.fromEntries(["out", "engine", "expected", "card", "description", "metadata", "definition", "plugin", "image", "art"]
  .map(key => [key, { type: "string" }]));
const { values: v } = parseArgs({ options });
if (!v.out || !v.expected || !v.description || !/^[0-9a-f]{40}$/.test(v.engine ?? "")
    || !/^[A-Z0-9]+-\d{3}$/.test(v.card ?? "") || !(v.metadata || v.definition || v.plugin || v.image)
    || Boolean(v.image) !== Boolean(v.art)) throw new Error("需要输出目录、目标引擎、当前内容版本、卡号、说明和至少一项修订。图片须提供逻辑画种路径。");
const files = {};
async function put(name, bytes) {
  await writeFile(path.join(v.out, name), bytes, { flag: "wx" });
  files[name] = createHash("sha256").update(bytes).digest("hex");
}
await mkdir(v.out);
if (v.metadata) {
  const rows = JSON.parse(await readFile(v.metadata, "utf8"));
  const matches = (Array.isArray(rows) ? rows : [rows]).filter(row => row.number === v.card);
  if (matches.length !== 1 || !matches[0].name || !matches[0].type || !Array.isArray(matches[0].effectTags))
    throw new Error("卡表中需要一份与目标卡号一致的完整结构化资料");
  await put("metadata.json", Buffer.from(JSON.stringify(matches[0])));
}
if (v.definition) {
  const def = JSON.parse(await readFile(v.definition, "utf8"));
  if (!Object.hasOwn(def, v.card)) throw new Error("源文件中缺少该卡的完整定义");
  await put("card.json", Buffer.from(JSON.stringify({ [v.card]: def[v.card] })));
}
if (v.plugin) await put("effect.dll", await readFile(v.plugin));
const variants = {};
if (v.image) {
  const base = `/cards/${v.card.split("-")[0].toLowerCase()}/${v.card}`;
  if (!v.art.startsWith(base) || !/^[a-zA-Z_0-9-]*\.(png|jpe?g)$/i.test(v.art.slice(base.length)))
    throw new Error("画种路径与卡号不匹配");
  const source = await readFile(v.image);
  const specs = [{ key: "original" }, { key: "thumb", width: 128 }, { key: "display", width: 960 },
    ...CATALOG_IMAGE_VARIANTS.map(s => ({ ...s, key: String(s.width), avif: true }))];
  for (const spec of specs) {
    let image = sharp(source).rotate();
    if (spec.width) image = image.resize({ width: spec.width, withoutEnlargement: !spec.avif });
    const name = spec.key + (spec.avif ? ".avif" : ".webp");
    const bytes = await (spec.avif ? image.avif({ quality: spec.quality }) : image.webp({ quality: 88 })).toBuffer();
    await put(name, bytes);
    variants[spec.key] = files[name] + path.extname(name);
  }
}
await writeFile(path.join(v.out, "package.json"), JSON.stringify({
  schema: 2, engine: v.engine, expected: v.expected, card: v.card, description: v.description, art: v.art, variants, files,
}));
console.log(`已生成 ${v.card} 的内容包 ${v.out}`);
