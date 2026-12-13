import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import {
  encodeList, decodeList, freshList, moveCard, moveRow, shareLink, MAX_CARDS, MAX_ROWS,
} from "../src/components/collection/tierList.ts";

const pool = new Map(["OP01-001", "ST12-003", "P-001", "PRB01-001", "EB03-123"].map(code => [code, {}]));

test("拖动可跨档、同档排序、退回候选并保留其他档位", () => {
  const start = freshList();
  let list = start;
  for (const code of pool.keys()) list = moveCard(list, code, 0);
  list = moveCard(list, "P-001", 2);
  list = moveCard(list, "OP01-001", 0, "EB03-123");
  assert.deepEqual(list.rows[0].cards, ["ST12-003", "PRB01-001", "OP01-001", "EB03-123"]);
  assert.deepEqual(list.rows[2].cards, ["P-001"]);
  assert.equal(moveCard(list, "P-001", 2, "P-001"), list);
  list = moveRow(list, 2, 0);
  assert.equal(list.rows[0].label, "B");
  assert.deepEqual(moveCard(list, "P-001", -1).rows[0].cards, []);
  assert.deepEqual(start, freshList());
});

test("仅通过链接还原中文标题、档名、卡号与顺序，不携带原页面的私有参数", () => {
  const list = { title: "我的强度榜 🌊", rows: [{ label: "强力", cards: [...pool.keys()] }, { label: "待定", cards: [] }] };
  const url = new URL(shareLink("https://example.test/home?pin=123&view=stats#private", list));
  assert.equal(url.hash, "");
  assert.deepEqual([...url.searchParams.keys()], ["view", "tab", "sub"]);
  assert.equal(url.searchParams.get("tab"), "tiers");
  const copy = decodeList(url.searchParams.get("sub"), new Map([...pool].reverse()));
  assert.deepEqual(copy, list);
  copy.rows[0].cards.pop();
  assert.equal(list.rows[0].cards.length, 5);
});

test("损坏链接、重复卡号、未知卡、超长标题与超额档位无法覆盖草稿", () => {
  for (const value of ["v1.!!", "v2.ABC", "v1." + "a".repeat(2500),
    encodeList(moveCard(freshList(), "OP01-999", 0)),
    encodeList({ ...freshList(), title: "字".repeat(33) }),
    encodeList({ title: "重复", rows: [{ label: "S", cards: ["OP01-001", "OP01-001"] }] }),
    encodeList({ title: "过多档位", rows: Array(MAX_ROWS + 1).fill({ label: "S", cards: [] }) }),
  ]) assert.equal(decodeList(value, pool), null);
});

test("完整卡池按卡号稳定往返，满载榜单的链接适合二维码容量", async () => {
  const root = new URL("../public/data/", import.meta.url);
  const files = (await readdir(root)).filter(name => /^(?:(?:OP|ST|EB|PRB)\d\d|P)\.json$/.test(name));
  const cards = [];
  for (const file of files) {
    const values = JSON.parse(await readFile(new URL(file, root), "utf8"));
    cards.push(...values.map(card => card.number));
  }
  assert.ok(cards.length > MAX_CARDS);
  const available = new Map(cards.map(code => [code, true]));
  for (let i = 0; i < cards.length; i += MAX_CARDS) {
    const list = { title: "中".repeat(32), rows: Array.from({ length: MAX_ROWS }, (_, row) => ({
      label: "档".repeat(10), cards: row ? [] : cards.slice(i, i + MAX_CARDS),
    })) };
    assert.deepEqual(decodeList(encodeList(list), available), list);
    assert.ok(shareLink("https://example.test/home", list).length < 2200);
    if (i === 0) assert.equal(moveCard(list, cards[MAX_CARDS], 0), list);
  }
});
