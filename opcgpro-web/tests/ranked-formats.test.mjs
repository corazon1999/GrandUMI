import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("标准与超限排位使用独立队列、资料和榜单", async () => {
  const [lobby, leaderboard, store, protocol, types, bridge, roomManager] = await Promise.all([
    readSource("../src/components/home/LobbyPanel.tsx"),
    readSource("../src/components/home/LeaderLeaderboardPanel.tsx"),
    readSource("../src/store/netStore.ts"),
    readSource("../src/net/HomeProtocol.ts"),
    readSource("../src/types/net.ts"),
    readSource("../../服务端WebSocket/WebSocketBridge.cs"),
    readSource("../../服务端WebSocket/Game/GameRoomManager.cs"),
  ]);

  assert.match(types, /RankedMode = "standard" \| "wild"/);
  assert.match(types, /MatchQueueKind = "ranked" \| "rankedWild" \| "casualStandard" \| "casual"/);
  assert.match(store, /rankProfiles: Record<RankedMode/);
  assert.match(store, /rankLeaderboards: Record<RankedMode/);
  assert.match(protocol, /requestRankSnapshot\(mode: RankedMode = "standard"\)/);
  assert.match(lobby, /aria-label=\{isRanked \? "排位模式" : "休闲模式"\}/);
  assert.match(lobby, /setMatchQueueKind\(isRanked \? "rankedWild" : "casual"\)/);
  assert.match(leaderboard, /useState<RankedMode>\("standard"\)/);
  assert.match(leaderboard, /aria-label="排位榜模式"/);
  assert.match(bridge, /WildRankedMatchQueue/);
  assert.match(bridge, /DeckValidator\.FormatStandard/);
  assert.match(roomManager, /MatchKind\.RankedWild/);
});

test("标准排位默认展示且超限排位只放宽轮换卡", async () => {
  const [validator, cardInfo, cardDatabase, rankedStore] = await Promise.all([
    readSource("../../服务端WebSocket/Game/Validation/DeckValidator.cs"),
    readSource("../../服务端WebSocket/Cards/CardInfo.cs"),
    readSource("../../服务端WebSocket/Cards/CardDatabase.cs"),
    readSource("../../服务端WebSocket/Game/Ranked/RankedStore.cs"),
  ]);

  assert.match(validator, /FormatStandard = "Standard"/);
  assert.match(validator, /FormatPublicUnrestricted = "PublicUnrestricted"/);
  assert.match(validator, /StandardLegalSubscriptOneCards/);
  assert.match(validator, /card\.Subscript == 1/);
  assert.match(cardInfo, /public int Subscript/);
  assert.match(cardDatabase, /Subscript\s*= ParseSubscript\(r\.subscript\)/);
  assert.match(rankedStore, /ranked-wild\.db/);
  assert.match(rankedStore, /GRANDUMI_RANKED_WILD_DB/);
});

test("排位模式切换在手机竖屏保持可见且触控区域合格", async () => {
  const [lobby, leaderboard] = await Promise.all([
    readSource("../src/components/home/LobbyPanel.tsx"),
    readSource("../src/components/home/LeaderLeaderboardPanel.tsx"),
  ]);

  assert.match(lobby, /overflow-y-auto px-4 py-3/);
  const styles = await readSource("../src/components/home/Lobby.module.css");
  assert.match(styles, /@media \(max-height: 800px\)\s*\{\s*\.hero/);
  assert.match(lobby, /aria-label=\{isRanked \? "排位模式" : "休闲模式"\}/);
  assert.match(lobby, /min-h-11 rounded-lg px-3 text-sm font-black/);
  assert.match(leaderboard, /aria-label="排位榜模式"/);
  assert.equal([...leaderboard.matchAll(/className=\{TAB_BASE \+ " flex-1 " \+ \(rankedMode ===/g)].length, 2);
  const siteChrome = await readSource("../src/components/ui/SiteChrome.tsx");
  assert.match(siteChrome, /export const TAB_BASE\s*=\s*"[^"]*\bmin-h-11\b/);
});
