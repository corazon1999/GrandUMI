import assert from "node:assert/strict";
import test from "node:test";
import { localizeGameLogLine } from "../src/i18n/gameLog.mjs";
import { translateText } from "../src/i18n/core.mjs";

test("卡号大图按钮的三语标签保留卡号", () => {
  const label = "查看卡牌 OP16-021 大图";
  assert.equal(translateText(label, "zh-CN"), label);
  assert.equal(translateText(label, "en"), "Enlarge card OP16-021");
  assert.equal(translateText(label, "ja"), "カード OP16-021 を拡大");
});

test("对局日志可用同一条原始记录切换中日英文", () => {
  const source = "[出牌] 我方打出【OP16-021 莫比】";
  assert.deepEqual(localizeGameLogLine(source, "zh-CN"), {
    category: "出牌",
    label: "出牌",
    content: "我方打出【OP16-021 莫比】",
    isTurnMark: false,
  });
  assert.deepEqual(localizeGameLogLine(source, "ja"), {
    category: "出牌",
    label: "カードを出す",
    content: "自分が「OP16-021 莫比」を出した",
    isTurnMark: false,
  });
  assert.deepEqual(localizeGameLogLine(source, "en"), {
    category: "出牌",
    label: "Play card",
    content: "You played “OP16-021 莫比”",
    isTurnMark: false,
  });
  assert.equal(localizeGameLogLine(source, "zh-CN").content, "我方打出【OP16-021 莫比】");
});

test("回合、攻防、附咚和结束日志保留对局数值与视角", () => {
  const examples = [
    ["[开局] 对手选择了后手", "Opponent chose to go second", "相手は後攻を選択"],
    ["—— 第 3 回合 · 我方回合 ——", "—— Turn 3 · You ——", "—— 第3ターン · 自分のターン ——"],
    ["[攻击] 玩家1【角色】? vs 玩家2【领袖】5000",
      "Player 1 attacked with “Character” (?) against “Leader” (Player 2, 5000)",
      "プレイヤー 1の「キャラクター」（?）がプレイヤー 2の「リーダー」（5000）にアタック"],
    ["[阻挡] 对手不进行阻挡", "Opponent passed without blocking", "相手はブロックしなかった"],
    ["[反击] 我方使用反击 +2000", "You used Counter +2000", "自分がカウンター +2000 を使用"],
    ["[咚] 我方为【领袖】附加 2 个咚", "You attached 2 DON!! to “Leader”", "自分が「リーダー」にドン!!を2枚付与"],
    ["[咚] 我方撤回了为【领袖】附加的 2 个咚", "You undid attaching 2 DON!! to “Leader”", "自分が「リーダー」へのドン!!2枚の付与を取り消した"],
    ["[结束] 双方同意因 Bug 平局", "Both players agreed to a draw due to a bug", "両者が不具合による引き分けに同意"],
  ];
  for (const [source, english, japanese] of examples) {
    assert.equal(localizeGameLogLine(source, "en").content, english);
    assert.equal(localizeGameLogLine(source, "ja").content, japanese);
  }
  assert.equal(localizeGameLogLine(examples[1][0], "ja").isTurnMark, true);
});

test("效果和公开日志保留已公开的卡号及未收录的文案", () => {
  assert.equal(
    localizeGameLogLine("[效果选择] 对手完成了 【OP11-054 奈美】 的非公开选择", "en").content,
    "Opponent made a private choice for “OP11-054 奈美”",
  );
  assert.equal(
    localizeGameLogLine("[效果选择] 我方处理 当前流程：“自定义效果说明” → 【是】、【OP01-001 路飞】", "ja").content,
    "自分が現在の手順を処理：「自定义效果说明」 → 「はい」、「OP01-001 路飞」",
  );
  assert.equal(
    localizeGameLogLine("[效果选择] 我方处理 【OP11-054 奈美】 → 未选择", "en").content,
    "You resolved “OP11-054 奈美” → No selection",
  );
  assert.equal(
    localizeGameLogLine("[公开] 对手公开 【OP16-010 耐休尔】、【OP16-021 莫比】", "en").content,
    "Opponent revealed “OP16-010 耐休尔”, “OP16-021 莫比”",
  );
  assert.equal(localizeGameLogLine("[新分类] 未收录的日志", "en").content, "未收录的日志");
});
