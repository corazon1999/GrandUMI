// 给 public/cards 树生成两档 WebP 和三档图鉴 AVIF：
// - public/cards-thumb：宽 128，供网格、列表和对战小卡使用。
// - public/cards-webp：最大宽 960，供悬停、详情和全屏大图使用。
// - public/cards-thumb/catalog-v1：图鉴按实际显示尺寸选择 AVIF。
// 同时生成实际仅以 20px 展示的状态图标 WebP。
//
// 用法：npm run gen:card-thumbs
// 增量：输出已存在且不旧于源文件则跳过；传入 --force 可强制重建全部缩略图。
// 注意：public/cards 是指向 D:\Self\GrandUMI\CardImages 的目录联接，sharp 会自动跟随。
//       cards-thumb/cards-webp 为本地派生产物(已 gitignore)，部署时需与 CardImages 一并同步到服务器，
//       或在服务器上跑一次本脚本。

import sharp from "sharp";
import { readFile, readdir, mkdir, rename, rm, stat } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { auditCardImageAssets } from "./check-card-image-assets.mjs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cardImagePaths } from "./build-card-image-versions.mjs";
import { CATALOG_IMAGE_VARIANTS } from "../src/lib/catalogImageVariants.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, "..", "public");
const SRC = path.join(PUBLIC, "cards");
const THUMB_DST = path.join(__dirname, "..", "public", "cards-thumb");
const DISPLAY_DST = path.join(__dirname, "..", "public", "cards-webp");
const STATUS_ICON_SRC = path.join(__dirname, "..", "public", "status-icons", "cannot-attack.png");
const STATUS_ICON_DST = path.join(__dirname, "..", "public", "status-icons", "cannot-attack.webp");
const THUMB_WIDTH = 128;
const THUMB_QUALITY = 62;
const DISPLAY_WIDTH = 960;
const DISPLAY_QUALITY = 84;
const CONC = 8;
const FORCE = process.argv.includes("--force");

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(png|jpe?g)$/i.test(e.name)) yield p;
  }
}

async function isFresh(src, out) {
  try {
    const [s, o] = await Promise.all([stat(src), stat(out)]);
    return o.mtimeMs >= s.mtimeMs; // 输出不旧于源 → 跳过
  } catch {
    return false;
  }
}

let done = 0, thumbOk = 0, displayOk = 0, catalogOk = 0, skip = 0, fail = 0;

async function generateVariant(src, out, width, quality, alphaQuality) {
  if (!FORCE && await isFresh(src, out)) return false;
  await mkdir(path.dirname(out), { recursive: true });
  await sharp(src)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality, alphaQuality, smartSubsample: true })
    .toFile(out);
  return true;
}

async function generateStatusIcon() {
  const changed = await generateVariant(
    STATUS_ICON_SRC,
    STATUS_ICON_DST,
    96,
    80,
    90,
  );
  console.log(`状态图标: ${changed ? "已生成" : "已是最新"} → ${STATUS_ICON_DST}`);
}

async function generateCatalogVariants(src, key) {
  let generated = 0;
  for (const { directory, width, quality } of CATALOG_IMAGE_VARIANTS) {
    const out = path.join(PUBLIC, directory, `${key}.avif`);
    if (!FORCE && await isFresh(src, out)) continue;
    await mkdir(path.dirname(out), { recursive: true });
    // 固定输出宽度以符合 srcset 的宽度描述；少数小源图仍保持原有画质上限。
    const staging = path.join(path.dirname(out), `.${randomUUID()}.avif`);
    try {
      await sharp(src).resize({ width }).avif({ quality, effort: 4, chromaSubsampling: "4:4:4" }).toFile(staging);
      await rename(staging, out);
    } finally {
      await rm(staging, { force: true });
    }
    generated++;
  }
  return generated;
}

async function main() {
  const sources = new Map();
  for await (const source of walk(SRC)) {
    const key = path.relative(SRC, source).replace(/\.(png|jpe?g)$/i, "").split(path.sep).join("/");
    if (sources.has(key)) throw new Error(`存在同名卡图原图：${key}`);
    sources.set(key, source);
  }
  const manifest = JSON.parse(await readFile(path.join(PUBLIC, "data", "imageManifest.json"), "utf8"));
  const all = [...new Set([...sources.keys(), ...cardImagePaths(manifest)])];
  console.log(
    `共 ${all.length} 张待处理 → 小图 ${THUMB_WIDTH}px / 展示图最大 ${DISPLAY_WIDTH}px / 图鉴三档 AVIF`,
  );

  let i = 0;
  async function worker() {
    while (i < all.length) {
      const key = all[i++];
      const source = sources.get(key);
      const displayOut = path.join(DISPLAY_DST, `${key}.webp`);
      try {
        const [newThumb, newDisplay, newCatalog] = await Promise.all([
          source ? generateVariant(source, path.join(THUMB_DST, `${key}.webp`), THUMB_WIDTH, THUMB_QUALITY, 80) : false,
          source ? generateVariant(source, displayOut, DISPLAY_WIDTH, DISPLAY_QUALITY, 90) : false,
          // 历史异画可能只保留了高清 WebP，继续使用同一画面生成图鉴分档。
          generateCatalogVariants(source ?? displayOut, key),
        ]);
        if (!newThumb && !newDisplay && !newCatalog) skip++;
        thumbOk += Number(newThumb);
        displayOk += Number(newDisplay);
        catalogOk += newCatalog;
      } catch (e) {
        fail++;
        console.error("生成失败", key, e.message);
      }
      if (++done % 300 === 0) console.log(`${done}/${all.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));
  await generateStatusIcon();
  console.log(
    `完成：小图新生成=${thumbOk} 展示图新生成=${displayOk} 图鉴分档新生成=${catalogOk} 全部跳过=${skip} 失败=${fail}`,
  );
  if (fail > 0) process.exitCode = 1;

  const audit = await auditCardImageAssets(PUBLIC);
  if (audit.duplicateOutputs.length > 0 || audit.failures.length > 0) {
    console.error(
      `生成后校验失败：同名输出=${audit.duplicateOutputs.length}，缺失/过期/损坏=${audit.failures.length}`,
    );
    for (const item of audit.failures.slice(0, 20)) {
      console.error(`- [${item.variant}] ${item.relativePath}（${item.reason}）`);
    }
    process.exitCode = 1;
  } else {
    console.log(`生成后校验通过：${audit.sourceCount} 张原图的 WebP 和图鉴 AVIF 均完整可用。`);
    execFileSync(process.execPath, [path.join(__dirname, "build-card-image-versions.mjs")], { stdio: "inherit" });
  }
}

main();
