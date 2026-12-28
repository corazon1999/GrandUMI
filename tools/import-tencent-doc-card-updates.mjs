#!/usr/bin/env node
/**
 * 从公开的「Dr.OPCG蛋头岛卡牌翻译」腾讯文档读取已填写的卡牌，
 * 生成项目卡牌 JSON、下载中文卡图，并更新图片清单。
 *
 * 用法：
 *   node tools/import-tencent-doc-card-updates.mjs OP18 EB05
 *   node tools/import-tencent-doc-card-updates.mjs EB06 ST37 ST38 --new-only --local-art=图片目录
 */

import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
import { normalizeCardColor } from "./card-color-normalizer.mjs";
import {
  canonicalSpritePath,
  describeCardChanges,
  describeCompatibility,
  mergeImageSprites,
  mergeCardUpdates,
} from "./card-update-merge.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DOCUMENT_ID = "DSkVsU1lkSnhPdmlk";
const DOCUMENT_URL = `https://docs.qq.com/sheet/${DOCUMENT_ID}`;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36";

const SOURCES = {
  OP18: {
    tab: "sla67z",
    setName: "补充包【OPC-18】",
    subscript: 4,
  },
  EB05: {
    tab: "pk9w4p",
    setName: "特别补充包【EBC-05】",
    subscript: 4,
  },
  EB06: {
    tab: "fy88nf",
    setName: "特别补充包【EBC-06】",
    subscript: 5,
  },
  ST37: {
    tab: "a2o53u",
    setName: "起始卡组【ST-37】",
    subscript: 5,
  },
  ST38: {
    tab: "a2o53u",
    setName: "起始卡组【ST-38】",
    subscript: 5,
  },
};

const PREVIEW = process.argv.includes("--preview");
const localArtDirectory = process.argv.find(value => value.startsWith("--local-art="))?.slice("--local-art=".length);
const newOnly = process.argv.includes("--new-only");
const requestedSets = process.argv
  .slice(2)
  .filter((value) => !value.startsWith("--"))
  .map((value) => value.toUpperCase())
  .filter(Boolean);
const setCodes = requestedSets.length ? requestedSets : Object.keys(SOURCES);

// 2026-10-08 已逐张核对中文卡图：补足表格空缺并纠正误填字段。
// 卡面是这些固定资料的依据，后续重复导入也应保留校正结果。
const CARD_FACE_OVERRIDES = {
  "EB06-004": { rarity: "R" },
  // 2026-10-30：最后公开的路飞秘藏卡已核对中文卡面，为第5角标。
  "OP18-118": { subscript: 5 },
  // 2026-10-29：新公开卡均为第5角标，补齐实物照片可核对的数值与双属性。
  ...Object.fromEntries("002 004 005 006 007 008 009 012 014 019 020 023 026 027 030 033 035 037 038 039 040 042 043 045 049 050 053 054 057 058 059 062 067 068 071 072 073 074 080 081 082 083 087 088 090 094 095 096 097 098 099 102 104 105 107 109 110 114 115 116 117"
    .split(" ").map(suffix => [`OP18-${suffix}`, { subscript: 5 }])),
  "OP18-027": { property: "斩/射", subscript: 5 },
  "OP18-045": { alsoNames: ["山智"], subscript: 5 },
  "OP18-050": { property: "特/知", subscript: 5 },
  "OP18-053": { name: "Mr.7&Miss.父亲节", subscript: 5 },
  "OP18-054": { property: "打/射", subscript: 5 },
  "OP18-098": { keyWords: "中将/海军", subscript: 5 },
  "OP18-102": { property: "打", power: "6000", cost: "4", counter: "反击+1000", keyWords: "CP6", subscript: 5 },
  "OP18-116": { keyWords: "CP9", subscript: 5 },
  // 2026-10-27 已核对的五张中文卡面均为第5角标，051为双属性。
  "OP18-013": { subscript: 5 },
  // 2026-10-28 两张补图已核对，均为第5角标。
  "OP18-018": { property: "", subscript: 5 },
  "OP18-103": { subscript: 5 },
  "OP18-029": { subscript: 5 },
  "OP18-051": { property: "斩/打", subscript: 5 },
  "OP18-064": { subscript: 5 },
  "OP18-070": { subscript: 5 },
  // 2026-10-23 新公开卡为第5角标；108卡面为零力量，名称去除表格的不可见字符。
  "OP18-092": { subscript: 5 },
  "OP18-108": { name: "范克弗里德", power: "0", subscript: 5 },
  // 2026-10-20 新公开卡均为第5角标，两张低力量角色明确保留零力量。
  "OP18-015": { power: "0", subscript: 5 },
  "OP18-036": { power: "0", subscript: 5 },
  "OP18-047": { subscript: 5 },
  "OP18-075": { property: "", subscript: 5 },
  "OP18-077": { property: "", subscript: 5 },
  // 2026-10-15 新公开卡均为第5角标，052为双属性。
  "OP18-010": { subscript: 5 },
  "OP18-032": { subscript: 5 },
  "OP18-052": { property: "打/特", subscript: 5 },
  "OP18-063": { subscript: 5 },
  "OP18-085": { power: "0", subscript: 5 },
  "OP18-101": { subscript: 5 },
  "OP18-111": { subscript: 5 },
  // 2026-10-09 新公开卡均为第5角标，055为双属性。
  "OP18-017": { subscript: 5 },
  "OP18-055": { property: "斩/打", subscript: 5 },
  "OP18-069": { subscript: 5 },
  "OP18-089": { subscript: 5 },
  "OP18-091": { subscript: 5 },
  "OP18-106": { subscript: 5 },
  "EB05-003": { subscript: 5 },
  "EB05-008": { property: "", subscript: 5 },
  "EB05-015": { subscript: 5 },
  "EB05-019": { property: "", subscript: 5 },
  "EB05-026": { subscript: 5 },
  "EB05-032": { subscript: 5 },
  "EB05-033": { subscript: 5 },
  "EB05-035": { subscript: 5 },
  "EB05-040": { property: "", subscript: 5 },
  "EB05-041": { subscript: 5 },
  "EB05-049": { property: "", subscript: 5 },
  "EB05-058": { subscript: 5 },
  "EB05-059": { property: "", subscript: 5 },
  "EB05-030": { color: "蓝", type: "事件", property: "", subscript: 5 },
  "OP18-011": { power: "0", subscript: 5 },
  "OP18-024": { power: "0", subscript: 5 },
  "OP18-034": { subscript: 5 },
  "OP18-046": { property: "特/知", rarity: "SR", subscript: 5 },
  "OP18-048": { subscript: 5 },
  "OP18-061": { power: "0", counter: "反击+1000", subscript: 5 },
  "OP18-084": { subscript: 5 },
  "OP18-093": { subscript: 5 },
  "OP18-100": { subscript: 5 },
  "OP18-113": { subscript: 5 },
};

// 腾讯文档尚未补图的刻耳贝洛斯，经用户确认暂用日文卡面；文档补中文图后自动优先使用中文图。
export function withTencentImageFallback(card) {
  if (card.number !== "OP18-085" || card.chineseImageUrl || card.originalImageUrl) return card;
  return { ...card, originalImageUrl: "https://images.tcg-portal.jp/cards/onepiece/65141750-8c9b-40b9-a569-e2e49175a97f/full.webp" };
}

function readVarint(buffer, offset) {
  let value = 0;
  let shift = 0;
  let cursor = offset;
  while (cursor < buffer.length) {
    const byte = buffer[cursor++];
    value += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return [value, cursor];
    shift += 7;
    if (shift > 53) throw new Error("protobuf varint 超出安全整数范围");
  }
  throw new Error("protobuf varint 意外结束");
}

function parseMessage(buffer) {
  const fields = [];
  let offset = 0;
  while (offset < buffer.length) {
    let tag;
    [tag, offset] = readVarint(buffer, offset);
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    let value;
    if (wire === 0) {
      [value, offset] = readVarint(buffer, offset);
    } else if (wire === 1) {
      value = buffer.subarray(offset, offset + 8);
      offset += 8;
    } else if (wire === 2) {
      let length;
      [length, offset] = readVarint(buffer, offset);
      value = buffer.subarray(offset, offset + length);
      offset += length;
    } else if (wire === 5) {
      value = buffer.subarray(offset, offset + 4);
      offset += 4;
    } else {
      throw new Error(`暂不支持 protobuf wire type ${wire}`);
    }
    if (offset > buffer.length) throw new Error("protobuf 字段长度越界");
    fields.push({ field, wire, value });
  }
  return fields;
}

function fieldsOf(message, field) {
  return message.filter((item) => item.field === field);
}

function child(field) {
  return parseMessage(field.value);
}

function directText(field) {
  if (!field) return "";
  const textField = fieldsOf(child(field), 1)[0];
  return textField?.wire === 2 ? textField.value.toString("utf8") : "";
}

function richText(field) {
  let result = "";
  for (const runField of fieldsOf(child(field), 3)) {
    const contentField = fieldsOf(child(runField), 3)[0];
    if (!contentField) continue;
    const textField = fieldsOf(child(contentField), 1)[0];
    if (textField?.wire === 2) result += textField.value.toString("utf8");
  }
  return result;
}

export function decodeSheetRows(buffer, setCode) {
  const top = child(fieldsOf(parseMessage(buffer), 1)[0]);
  const sheetSection = fieldsOf(top, 5).find((field) => {
    try {
      return fieldsOf(child(field), 19).length > 0;
    } catch {
      return false;
    }
  });
  if (!sheetSection) throw new Error(`${setCode} 未找到工作表数据区`);

  const sheet = child(fieldsOf(child(sheetSection), 19)[0]);
  const shared = child(fieldsOf(sheet, 5)[0]);
  const plainValues = fieldsOf(shared, 1).map(directText);
  const richValues = fieldsOf(shared, 2).map(richText);
  const numericValues = fieldsOf(shared, 3).map((field) => {
    const numberField = fieldsOf(child(field), 1)[0];
    return numberField.value.readDoubleLE(0);
  });

  const rows = new Map();
  for (const cellField of fieldsOf(sheet, 6)) {
    const cell = child(cellField);
    const row = fieldsOf(cell, 1)[0]?.value ?? 0;
    const column = fieldsOf(cell, 2)[0]?.value ?? 0;
    const data = child(fieldsOf(cell, 3)[0]);
    const valueType = fieldsOf(data, 1)[0]?.value;
    const valueReference = fieldsOf(data, 2)[0];
    let value = "";
    if (valueReference) {
      // protobuf 省略默认值 0，不能把明确填写的零或共享表第零项当成空白。
      const reference = fieldsOf(child(valueReference), 1)[0]?.value ?? 0;
      if (valueType === 4) value = plainValues[reference] ?? "";
      if (valueType === 6) value = richValues[reference] ?? "";
      if (valueType === 2) {
        const number = reference >= 129
          ? numericValues[reference - 129]
          : reference;
        value = Number.isFinite(number) ? String(number) : "";
      }
    }

    let imageUrl = "";
    const payloadField = fieldsOf(data, 17)[0];
    if (payloadField) {
      const payload = directText(payloadField);
      imageUrl = payload.match(/https:\/\/[^"\]]+/)?.[0] ?? "";
    }

    if (!rows.has(row)) rows.set(row, new Map());
    rows.get(row).set(column, { value: value.trim(), imageUrl });
  }

  return rows;
}

export function decodeSheet(buffer, setCode) {
  const rows = decodeSheetRows(buffer, setCode);
  const valueAt = (columns, index) => columns.get(index)?.value ?? "";
  const imageAt = (columns, index) => columns.get(index)?.imageUrl ?? "";
  const cards = [];
  for (const [row, columns] of rows) {
    // 新预组共用工作表未设置异画列，卡号及后续资料比主弹表左移一列。
    const numberPattern = new RegExp(`^${setCode}-\\d{3}$`);
    const numberColumn = [4, 3].find(column => numberPattern.test(valueAt(columns, column).toUpperCase()));
    if (numberColumn === undefined) continue;
    const printed = valueAt(columns, numberColumn).toUpperCase();
    const name = valueAt(columns, numberColumn + 2);
    if (!name) continue;
    // 日熊卡面为004。摩根样图编号暂不可辨，按表内006位暂存，待正式卡表确认。
    const number = printed === "EB06-004" && name === "摩根" ? "EB06-006" : printed;
    cards.push({
      row: row + 1,
      number,
      rarity: valueAt(columns, numberColumn + 1),
      name,
      color: valueAt(columns, numberColumn + 3),
      type: valueAt(columns, numberColumn + 4),
      property: valueAt(columns, numberColumn + 5),
      keyWords: valueAt(columns, numberColumn + 6),
      power: valueAt(columns, numberColumn + 7),
      cost: valueAt(columns, numberColumn + 8),
      counter: valueAt(columns, numberColumn + 9),
      effectText: valueAt(columns, numberColumn + 10),
      trigger: valueAt(columns, numberColumn + 11),
      originalImageUrl: imageAt(columns, 1),
      chineseImageUrl: imageAt(columns, 2),
      alternateImageUrl: numberColumn === 4 ? imageAt(columns, 3) : "",
    });
  }
  if (setCode === "EB06" && new Set(cards.map(card => card.number)).size !== cards.length)
    throw new Error("EB06 存在重复卡号，请先核对样图和表格位置。");
  return cards.sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true }));
}

export function normalizeCard(card, setCode) {
  const source = SOURCES[setCode];
  const typeMap = {
    LEADER: "领航",
    CHARACTER: "角色",
    EVENT: "事件",
    STAGE: "舞台",
  };
  const type = card.rarity === "L" ? "领航" : (typeMap[card.type] ?? card.type);
  const counterNumber = card.counter.match(/\d+/)?.[0] ?? "";
  const trigger = card.trigger && !card.trigger.startsWith("【触发】")
    ? `【触发】${card.trigger}`
    : card.trigger;
  return {
    number: card.number,
    name: card.name,
    color: normalizeCardColor(card.number, card.color),
    type,
    property: ["事件", "舞台"].includes(type) ? "" : card.property.replaceAll("斬", "斩").replaceAll("？", "?").replace(/[,，]/g, "/"),
    power: card.power === "-" ? "" : card.power,
    cost: card.cost === "-" ? "" : card.cost,
    keyWords: card.keyWords.replace(/[・,，]/g, "/"),
    counter: counterNumber ? `反击+${counterNumber}` : "",
    effectText: card.effectText,
    effectEvent: "",
    rarity: card.rarity,
    subscript: source.subscript,
    trigger,
    set: source.setName,
    image: `/cards/${setCode.toLowerCase()}/${card.number}.png`,
    cartograph: "",
    ...(CARD_FACE_OVERRIDES[card.number] ?? {}),
  };
}

// 旧快照中的摩根曾占用日熊编号。必须在按卡号筛选新卡前拆开，防止旧名称变成日熊别名。
function correctMorganNumber(cards) {
  const old = cards.find(c => c.number === "EB06-004" && c.name === "摩根");
  if (!old) return cards;
  const target = cards.find(c => c.number === "EB06-006");
  if (target && target.name !== "摩根") throw new Error("EB06-006 已被其他卡牌占用，请复核摩根编号。");
  const rest = cards.filter(c => c !== old);
  if (!target) rest.push({ ...old, number: "EB06-006", image: "/cards/eb06/EB06-006.png" });
  return rest;
}

// 表格曾将罗宾误填到035。先恢复033身份，再执行通常的空值兼容，
// 避免把罗宾名称、能力和别名错误继承给斯皮德。重复导入不会再次迁移。
export function mergeTencentCardUpdates(existingCards, importedCards) {
  existingCards = correctMorganNumber(existingCards);
  const oldRobin = existingCards.find(card => card.number === "EB05-035" && card.name === "妮古·罗宾");
  const robin = importedCards.find(card => card.number === "EB05-033" && card.name === "妮古·罗宾");
  const speed = importedCards.find(card => card.number === "EB05-035" && card.name === "斯皮德");
  if (!oldRobin || !robin || !speed) return mergeCardUpdates(existingCards, importedCards);
  const corrected = existingCards.filter(card => card.number !== "EB05-035");
  if (!corrected.some(card => card.number === "EB05-033")) {
    corrected.push({ ...oldRobin, number: robin.number, image: robin.image, cartograph: "" });
  }
  return mergeCardUpdates(corrected, importedCards);
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { Referer: DOCUMENT_URL, "User-Agent": USER_AGENT },
  });
  if (!response.ok) throw new Error(`请求失败 HTTP ${response.status}：${url}`);
  return response.text();
}

export async function loadSheetBuffer(tab, setCode) {
  const html = await fetchText(`${DOCUMENT_URL}?tab=${tab}`);
  const source = html.match(/<script[^>]+id="opendoc-jsonp"[^>]+src="([^"]+)/)?.[1];
  if (!source) throw new Error(`${setCode} 页面未找到 opendoc 接口`);
  const apiUrl = `https:${source.replaceAll("&amp;", "&")}`.replace("&&", "&");
  const jsonp = await fetchText(apiUrl);
  const payload = JSON.parse(jsonp.slice(jsonp.indexOf("(") + 1, jsonp.lastIndexOf(")")));
  const collab = payload.clientVars?.collab_client_vars;
  if (collab?.padSubId !== tab) {
    throw new Error(`${setCode} 工作表校验失败：期望 ${tab}，实际 ${collab?.padSubId}`);
  }
  const initial = collab.initialAttributedText?.text?.[0];
  const block = initial?.block_datas?.[0];
  if (!block?.related_sheet) throw new Error(`${setCode} 工作表没有可解码的数据块`);
  return inflateSync(Buffer.from(block.related_sheet, "base64"));
}

async function loadSharp() {
  const modulePath = process.env.GRANDUMI_SHARP_MODULE || path.join(
    ROOT,
    "opcgpro-web",
    "node_modules",
    "sharp",
    "lib",
    "index.js",
  );
  try {
    return (await import(pathToFileURL(modulePath).href)).default;
  } catch (error) {
    throw new Error(`无法加载图片处理依赖 sharp，请先安装前端依赖：${error.message}`);
  }
}

async function fetchImage(url) {
  const response = await fetch(url, {
    headers: { Referer: DOCUMENT_URL, "User-Agent": USER_AGENT },
  });
  if (!response.ok) throw new Error(`卡图下载失败 HTTP ${response.status}：${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 1024) throw new Error(`卡图内容异常，仅 ${buffer.length} 字节：${url}`);
  return buffer;
}

async function writeCardImages(cards, setCode, sharp, existingManifest) {
  const outputDir = path.join(ROOT, "CardImages", setCode.toLowerCase());
  await fs.mkdir(outputDir, { recursive: true });
  const written = new Map();
  for (const card of cards) {
    const filename = `${card.number}.png`;
    const localArt = localArtDirectory && !card.chineseImageUrl
      ? await fs.readFile(path.join(localArtDirectory, filename)).catch(error => {
        if (error.code !== "ENOENT") throw error;
        return null;
      })
      : null;
    const mainUrl = card.chineseImageUrl || (localArt ? "" : card.originalImageUrl);
    if (!mainUrl && !localArt) {
      const existingSprites = existingManifest[card.number];
      const existingImage = path.join(outputDir, `${card.number}.png`);
      if (existingSprites?.length && await fs.stat(existingImage).then(() => true, () => false)) {
        console.log(`  卡图 ${card.number}：新表未提供，保留已有图片`);
        continue;
      }
      throw new Error(`${card.number} 缺少卡图，且本地没有可兼容的旧图`);
    }
    const tasks = [{ url: mainUrl, filename, localArt }];
    if (card.alternateImageUrl && card.alternateImageUrl !== mainUrl) {
      tasks.push({ url: card.alternateImageUrl, filename: `${card.number}_01.png` });
    }
    const sprites = [];
    for (const task of tasks) {
      const buffer = task.localArt ?? await fetchImage(task.url);
      const outputPath = path.join(outputDir, task.filename);
      await sharp(buffer)
        .resize({ width: 868, withoutEnlargement: true })
        .png({ compressionLevel: 9, effort: 10 })
        .toFile(outputPath);
      const digest = createHash("sha256")
        .update(await fs.readFile(outputPath))
        .digest("hex")
        .slice(0, 12);
      sprites.push(`/cards/${setCode.toLowerCase()}/${task.filename}?v=${digest}`);
    }
    const mergedSprites = mergeImageSprites(
      existingManifest[card.number] ?? [],
      sprites,
      canonicalSpritePath(`/cards/${setCode.toLowerCase()}/${card.number}.png`),
    );
    written.set(card.number, mergedSprites);
    console.log(
      `  卡图 ${card.number}：${card.chineseImageUrl ? "文档中文图" : localArt ? "本地中文图" : "外文图"}为正画，${mergedSprites.length} 张`,
    );
  }
  return written;
}

function mergeManifestGroup(manifest, setCode, spritesByCard) {
  const setSprites = new Map(Object.entries(manifest)
    .filter(([number]) => number.startsWith(`${setCode}-`)));
  for (const [number, sprites] of spritesByCard) setSprites.set(number, sprites);
  const currentEntries = Object.entries(manifest)
    .filter(([number]) => !number.startsWith(`${setCode}-`));
  const setEntries = [...setSprites.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  const family = setCode.match(/^[A-Z]+/)?.[0] ?? setCode;
  const lastFamilyIndex = currentEntries.findLastIndex(([number]) =>
    number.startsWith(family) && /^\d/.test(number.slice(family.length)),
  );
  currentEntries.splice(lastFamilyIndex + 1, 0, ...setEntries);
  return Object.fromEntries(currentEntries);
}

async function writeJsonCopies(cards, setCode) {
  const json = `${JSON.stringify(cards, null, 2)}\n`;
  const targets = [
    path.join(ROOT, "卡牌数据_含原文", `${setCode}.json`),
    path.join(ROOT, "卡牌数据", `${setCode}.json`),
    path.join(ROOT, "opcgpro-web", "public", "data", `${setCode}.json`),
  ];
  await Promise.all(targets.map((target) => fs.writeFile(target, json, "utf8")));
}

async function readExistingCards(setCode) {
  const sourcePath = path.join(ROOT, "卡牌数据_含原文", `${setCode}.json`);
  try {
    const cards = JSON.parse(await fs.readFile(sourcePath, "utf8"));
    return Array.isArray(cards) ? cards : [];
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

async function main() {
  for (const setCode of setCodes) {
    if (!SOURCES[setCode]) throw new Error(`不支持的卡集：${setCode}`);
  }
  const sharp = PREVIEW ? null : await loadSharp();
  const manifestPath = path.join(ROOT, "opcgpro-web", "public", "data", "imageManifest.json");
  let manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  const updatedSets = new Map();
  for (const setCode of setCodes) {
    console.log(`读取 ${setCode}……`);
    const buffer = await loadSheetBuffer(SOURCES[setCode].tab, setCode);
    const existingCards = await readExistingCards(setCode);
    const knownCards = existingCards.filter(c => !(c.number === "EB06-004" && c.name === "摩根"));
    const sourceCards = decodeSheet(buffer, setCode)
      .filter(card => !newOnly || !knownCards.some(existing => existing.number === card.number))
      .map(withTencentImageFallback);
    if (!sourceCards.length) {
      if (!newOnly) throw new Error(`${setCode} 没有已填写的卡牌`);
      console.log(`  ${setCode} 没有新增卡牌`);
      continue;
    }
    const importedCards = sourceCards.map((card) => normalizeCard(card, setCode));
    const cards = mergeTencentCardUpdates(existingCards, importedCards);
    const changes = describeCardChanges(existingCards, cards);
    const compatibility = describeCompatibility(existingCards, importedCards);
    console.log(`  新增 ${changes.additions.length} 张：${changes.additions.join(", ") || "无"}`);
    for (const update of changes.updates) {
      console.log(`  更新 ${update.number}：${update.fields.join(", ")}`);
    }
    console.log(
      `  兼容处理：保留旧值 ${compatibility.blankFieldsPreserved.length} 项，非空冲突 ${compatibility.nonEmptyConflicts.length} 项`,
    );
    const missingChinese = sourceCards
      .filter((card) => !card.chineseImageUrl)
      .map((card) => card.number);
    console.log(`  文档中文图 ${sourceCards.length - missingChinese.length} 张`);
    if (missingChinese.length) console.log(`  文档暂缺中文图：${missingChinese.join(", ")}`);
    if (PREVIEW) {
      console.log(`  预演 ${setCode}：合并后 ${cards.length} 张，未写入文件`);
      continue;
    }
    const sprites = await writeCardImages(sourceCards, setCode, sharp, manifest);
    manifest = mergeManifestGroup(manifest, setCode, sprites);
    updatedSets.set(setCode, cards);
  }
  if (updatedSets.size) {
    for (const [setCode, cards] of updatedSets) {
      await writeJsonCopies(cards, setCode);
      console.log(`  数据 ${setCode}：${cards.length} 张`);
    }
    await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await main();
  if (!PREVIEW) await new Promise((resolve, reject) => {
  const migration = spawn(
    process.execPath,
    [path.join(ROOT, "tools", "strip-effecttext.mjs"), "--write", ...setCodes],
    { cwd: ROOT, stdio: "inherit" },
  );
  migration.once("error", reject);
  migration.once("exit", (code) => {
    if (code === 0) resolve();
    else reject(new Error(`结构化卡牌效果失败，退出码 ${code}`));
  });
  });
}
