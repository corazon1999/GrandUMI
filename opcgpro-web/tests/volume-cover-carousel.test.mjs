import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";

test("首页书目按卷号收齐 90 张可解码的独立竖版封面", async () => {
  const isbns = JSON.parse(await readFile(new URL("../src/data/volumeCoverIsbns.json", import.meta.url), "utf8"));
  assert.equal(isbns.length, 90);
  assert.equal(new Set(isbns).size, 90);
  assert.equal(isbns[0], "9784088725093");
  assert.equal(isbns.at(-1), "9784088815626");
  const hashes = new Set();
  for (const isbn of isbns) {
    assert.match(isbn, /^978\d{10}$/);
    const cover = await readFile(new URL(`../public/volume-covers/${isbn}.webp`, import.meta.url));
    const { format, width, height } = await sharp(cover).metadata();
    assert.ok(format === "webp" && width > 0 && height > width, isbn);
    hashes.add(createHash("sha256").update(cover).digest("hex"));
  }
  assert.equal(hashes.size, 90);
});
