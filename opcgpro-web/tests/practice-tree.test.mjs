import assert from "node:assert/strict";
import test from "node:test";
import { practiceRows } from "../src/components/game/practiceTree.ts";

function makeNode(id, parent, step) {
  return { id, parent, step, label: "练习动作", terminal: false, seat: null };
}

const tree = {
  version: 1, current: 4, maxNodes: 512, bytes: 128, maxBytes: 1048576,
  nodes: [
    makeNode(0, null, 0), makeNode(1, 0, 1), makeNode(2, 1, 2),
    makeNode(3, 0, 1), makeNode(4, 3, 2), makeNode(5, 1, 2),
    makeNode(6, 5, 3), makeNode(7, 4, 3),
  ],
};

test("分支树按走法排列，不混淆深度相同或晚产生的分支，突出当前路径", () => {
  const rows = practiceRows(tree);
  const ids = list => list.map(row => row.node.id);
  assert.deepEqual(ids(rows), [0, 1, 2, 5, 6, 3, 4, 7]);
  assert.deepEqual(ids(rows.filter(row => row.onRoute)), [0, 3, 4]);
  assert.deepEqual(ids(rows.filter(row => row.leaf)), [2, 6, 7]);
  assert.deepEqual(ids(rows.filter(row => row.fork)), [1, 2, 5, 3]);
  assert.deepEqual(rows.map(row => row.level), [0, 1, 2, 2, 2, 1, 1, 1]);
  assert.deepEqual(ids(practiceRows({ ...tree, current: 6 }).filter(row => row.onRoute)), [0, 1, 5, 6]);
});

test("版本不兼容、缺失祖先、重复或找不到当前节点时不提供跳转", () => {
  for (const patch of [
    { version: 2 }, { current: -1 }, { nodes: [] }, { nodes: tree.nodes.slice(1) },
    { nodes: tree.nodes.concat(tree.nodes[1]) }, { nodes: tree.nodes.concat(makeNode(8, 8, 4)) },
  ]) assert.deepEqual(practiceRows({ ...tree, ...patch }), []);
});

test("满容量的直线路径仍保留所有步骤且无需横向滚动", () => {
  const nodes = Array.from({ length: 512 }, (_, i) => makeNode(i, i === 0 ? null : i - 1, i));
  const rows = practiceRows({ ...tree, nodes, current: 511 });
  assert.equal(rows.length, 512);
  assert.ok(rows.every(row => row.level === 0 && row.onRoute));
});
