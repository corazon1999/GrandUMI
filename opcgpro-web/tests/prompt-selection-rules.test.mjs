import assert from "node:assert/strict";
import test from "node:test";
import { promptSelectionRules } from "../src/lib/promptSelectionRules.ts";

test("新快照中的明确规则优先于文案", () => {
  assert.deepEqual(promptSelectionRules({ minChoose: 1, allowZero: false, ordered: true, text: "放回牌库顶" }),
    { allowZero: false, ordered: true });
  assert.deepEqual(promptSelectionRules({ minChoose: 0, allowZero: true, ordered: false, text: "自选顺序" }),
    { allowZero: true, ordered: false });
});
