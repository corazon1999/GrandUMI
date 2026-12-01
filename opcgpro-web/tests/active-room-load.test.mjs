import assert from "node:assert/strict";
import test from "node:test";
import { retryMatchAdmission } from "../../tools/load/active-room-soak.mjs";

test("上一局结算和对手状态改变时有界重排，其他准入错误保留", () => {
  for (const code of ["terminal_finalizing", "match_opponent_unavailable"]) {
    const client = { joinedAt: 123, matchAfter: 45 };
    for (let attempt = 1; attempt <= 10; attempt++) {
      assert.equal(retryMatchAdmission(client, code, 3000), true);
      assert.deepEqual(client, { joinedAt: 0, matchAfter: 5000, admissionRetries: attempt });
    }
    assert.equal(retryMatchAdmission(client, code, 8000), false);
  }
  for (const code of [undefined, "account_in_game", "room_limit"]) {
    const client = {};
    assert.equal(retryMatchAdmission(client, code, 3000), false);
    assert.deepEqual(client, {});
  }
});
