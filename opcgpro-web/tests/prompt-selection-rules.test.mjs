import assert from "node:assert/strict";
import test from "node:test";
import { canConfirmCardSelection, promptSelectionRules } from "../src/lib/promptSelectionRules.ts";

test("山智登场和反击目标必须选中才能确认，空检索仍能继续", () => {
  const single = { minChoose: 0, maxChoose: 1 };
  for (const choices of [1, 6]) {
    assert.equal(canConfirmCardSelection(single, 0, choices, true), false);
    assert.equal(canConfirmCardSelection(single, 1, choices, true), true);
    assert.equal(canConfirmCardSelection(single, 2, choices, true), false);
  }
  assert.equal(canConfirmCardSelection(single, 0, 0, true), true);
  assert.equal(canConfirmCardSelection(single, 0, 0, false), false);
  assert.equal(canConfirmCardSelection({ minChoose: 2, maxChoose: 2 }, 1, 3, true), false);
});

test("新快照中的明确规则优先于文案", () => {
  assert.deepEqual(promptSelectionRules({ minChoose: 1, allowZero: false, ordered: true, text: "放回牌库顶" }),
    { allowZero: false, ordered: true });
  assert.deepEqual(promptSelectionRules({ minChoose: 0, allowZero: true, ordered: false, text: "自选顺序" }),
    { allowZero: true, ordered: false });
});
