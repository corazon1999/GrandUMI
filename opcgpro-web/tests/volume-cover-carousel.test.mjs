import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";

test("首页按卷号收齐 90 幅插画，每卷取景都位于对应原图内", async () => {
  const artwork = JSON.parse(await readFile(new URL("../src/data/volumeArtwork.json", import.meta.url), "utf8"));
  assert.equal(artwork.length, 90);
  assert.equal(new Set(artwork.map(art => art.isbn)).size, 90);
  assert.equal(artwork[0].isbn, "9784088725093");
  assert.equal(artwork.at(-1).isbn, "9784088815626");
  const hashes = new Set();
  for (const { isbn, coverWidth, left, top, width, height } of artwork) {
    assert.match(isbn, /^978\d{10}$/);
    const cover = await readFile(new URL(`../public/volume-covers/${isbn}.webp`, import.meta.url));
    const meta = await sharp(cover).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.width, coverWidth, isbn);
    assert.ok([left, top, width, height].every(n => Number.isInteger(n) && n > 0), isbn);
    assert.ok(left + width < coverWidth && top + height < meta.height, isbn);
    const crop = await sharp(cover).extract({ left, top, width, height }).raw().toBuffer();
    hashes.add(createHash("sha256").update(crop).digest("hex"));
  }
  assert.equal(hashes.size, 90);
});
