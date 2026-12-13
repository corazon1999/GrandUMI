import test from "node:test";
import assert from "node:assert/strict";
import { revealReplayHands } from "../src/lib/replayHands.ts";
import { DON_NAMES, SAMPLE_LINEUP, donBinding, donStorageKey, readPresets, setFace,
  updateBinding, validLineup } from "../src/components/collection/donLineup.ts";

test("逐位置配置十款咚卡，绑定和解绑不会修改原卡组的异画", () => {
  let lineup = "0000000000";
  DON_NAMES.forEach((_, i) => { lineup = setFace(lineup, i, String(i)); });
  assert.equal(lineup, SAMPLE_LINEUP);
  const source = { "OP01-001": "/cards/leader.png" };
  const binding = updateBinding(source, lineup);
  assert.equal(donBinding(binding), lineup);
  assert.deepEqual(updateBinding(binding, ""), source);
  assert.equal(donBinding(source), "");
  assert.equal(donBinding(), "");
});

test("错误的款式、位置、任意图片地址与旧格式不能冒充套装", () => {
  assert.equal(validLineup(1234567890), false);
  for (const value of [null, "", "001", "0".repeat(11), "012345678x", "//other/path"]) {
    assert.equal(validLineup(value), false);
    assert.equal(donBinding({ "DON!!": "/don/v1/" + value }), "");
  }
  assert.equal(donBinding({ "DON!!": "/don/v0/0123456789" }), "");
  assert.throws(() => setFace(SAMPLE_LINEUP, 10, "2"));
  assert.throws(() => setFace(SAMPLE_LINEUP, 3, "-"));
  assert.throws(() => updateBinding({}, "无效"));
});

test("分账号保存多份套装，游客、同名账号和损坏数据相互隔离", () => {
  assert.notEqual(donStorageKey("guest"), donStorageKey(""));
  assert.equal(donStorageKey("Alice"), donStorageKey("alice"));
  assert.notEqual(donStorageKey("Bob"), donStorageKey("alice"));
  const sets = [{ name: "甲", lineup: SAMPLE_LINEUP }, { name: "乙", lineup: "1111111111" }];
  assert.deepEqual(readPresets(JSON.stringify([...sets, {}, null, { name: "", lineup: SAMPLE_LINEUP }])), sets);
  assert.deepEqual(readPresets(null), []);
});

test("回放补全手牌时保留每帧双方实际咚卡外观，旧帧不读取本机套装", () => {
  const my = { deck: "3456789", active: "0", rest: "1", attached: "2" };
  const opponent = { deck: "000000", active: "", rest: "", attached: "" };
  const frames = revealReplayHands([
    { tick: 1, my: {}, opponent: {} },
    { tick: 2, my: { donFaces: my }, opponent: { donFaces: opponent },
      replayHands: [{ tick: 1, myCardNumbers: [], opponentCardNumbers: [] }] },
  ]);
  assert.equal(frames[0].my.donFaces, undefined);
  assert.deepEqual(frames[1].my.donFaces, my);
  assert.deepEqual(frames[1].opponent.donFaces, opponent);
});
