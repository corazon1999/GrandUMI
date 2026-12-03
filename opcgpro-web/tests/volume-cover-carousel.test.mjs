import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";

test("首页和大厅 90 卷插画的四档尺寸均与原画取景一致", async () => {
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
    const reference = await sharp(cover).extract({ left, top, width, height })
      .resize(32, 32, { fit: "fill" }).removeAlpha().raw().toBuffer();
    for (const targetWidth of [480, 640, 1024, 2048]) {
      const hd = sharp(await readFile(new URL(`../public/volume-art-hd/${targetWidth}/${isbn}.webp`, import.meta.url)));
      const info = await hd.metadata();
      assert.equal(info.format, "webp", isbn);
      assert.equal(info.width, targetWidth, isbn);
      assert.ok(Math.abs(info.height - height * targetWidth / width) <= 1, isbn);
      const thumbnail = await hd.resize(32, 32, { fit: "fill", fastShrinkOnLoad: false }).removeAlpha().raw().toBuffer();
      assert.equal(thumbnail.length, reference.length, isbn);
      const difference = thumbnail.reduce((sum, value, i) => sum + Math.abs(value - reference[i]), 0);
      assert.ok(difference / thumbnail.length < 5, `第 ${isbn} 卷高清图应与原插画的构图和色彩相符`);
    }
  }
  assert.equal(hashes.size, 90);
});
