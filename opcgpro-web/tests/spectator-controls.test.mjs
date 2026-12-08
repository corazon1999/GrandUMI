import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("主页可选四种观战权限和默认手牌公开策略", async () => {
  const panel = await read("src/components/home/SpectateSettingsPanel.tsx");
  for (const text of ["所有人", "关闭观战", "仅好友", "凭密码", "手牌隐藏", "手牌公开"]) {
    assert.match(panel, new RegExp(text));
  }
  assert.match(panel, /grandumi_spectate_settings/);
  assert.match(panel, /<details className=\{styles.spectate\} data-testid="spectate-settings">/);
  assert.match(panel, /<summary className=\{styles.spectateSummary\}>/);
  assert.match(panel, /role="switch" checked=\{handsPublic\} disabled=\{locked\}/);
});

test("密码观战入口收集六位码并交由服务端验证", async () => {
  const button = await read("src/components/home/SpectateJoinButton.tsx");
  const protocol = await read("src/net/HomeProtocol.ts");
  assert.match(protocol, /spectateCode: spectateCode\?\.trim\(\)/);
  assert.match(button, /code\.length !== 6/);
  assert.match(button, /normalizedMode === "closed"/);
  assert.match(button, /normalizedMode === "friends" && !isFriend/);
  assert.match(button, /env\(safe-area-inset-bottom\)/);
});

test("手牌申请、审批、冷却与踢出都有局内交互", async () => {
  const panel = await read("src/components/game/GameChatPanel.tsx");
  const protocol = await read("src/net/GameProtocol.ts");
  for (const text of ["申请查看主视角手牌", "等待玩家同意", "同意公开", "确认踢出"]) {
    assert.match(panel, new RegExp(text));
  }
  assert.match(panel, /observerHandRequestStatus !== "idle"/);
  assert.match(protocol, /case "MsgSpectatorKicked"[\s\S]*?const returnTo = store\.spectateReturnTo;[\s\S]*?setNavigateTo\(returnTo\)/);
});

test("观战授权后仅公开主视角手牌", async () => {
  const board = await read("src/components/game/GameBoard.tsx");
  assert.match(board, /const spectatorHandVisible = useGameStore\(\(s\) => s\.spectatorHandVisible\)/);
  assert.match(board, /side="opponent"[\s\S]{0,160}revealHands=\{isGameOver\}/);
  assert.match(board, /side="my"[\s\S]{0,200}revealObserverHand=\{isObserver && spectatorHandVisible\}/);
  assert.doesNotMatch(board, /side="opponent"[\s\S]{0,160}spectatorHandVisible/);
});

test("局内新增固定控件使用安全区变量", async () => {
  const [panel, page] = await Promise.all([
    read("src/components/game/GameChatPanel.tsx"),
    read("src/app/game/page.tsx"),
  ]);
  assert.match(panel, /var\(--layout-safe-left, env\(safe-area-inset-left\)\)/);
  assert.match(panel, /useLayoutQuarterTurn/);
  assert.match(panel, /rotateQuarterTurn/);
  assert.match(panel, /var\(--layout-safe-right, env\(safe-area-inset-right\)\)/);
  assert.match(panel, /rotateQuarterTurn \? "flex-col items-end" : "items-center"/);
  assert.match(panel, /var\(--layout-safe-bottom, env\(safe-area-inset-bottom\)\)/);
  assert.match(panel, /h-12 w-12/);
  assert.match(panel, /min-h-12 rounded-full/);
  assert.match(page, /min-h-12[\s\S]*退出观战/);
});
