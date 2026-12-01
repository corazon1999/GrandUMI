import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [store, models, bridge, main] = await Promise.all([
  readFile(new URL("../../服务端WebSocket/Persistence/PlayerDataStore.cs", import.meta.url), "utf8"),
  readFile(new URL("../../服务端WebSocket/Persistence/PlayerDataModels.cs", import.meta.url), "utf8"),
  readFile(new URL("../../服务端WebSocket/WebSocketBridge.cs", import.meta.url), "utf8"),
  readFile(new URL("../src/components/home/MainPanel.tsx", import.meta.url), "utf8"),
]);

test("新投稿默认待审核且公开广场仅读取已通过投稿", () => {
  assert.match(store, /DefaultCardBackGalleryPageSize = 40/);
  assert.match(store, /MaxCardBackGalleryPageSize = 50/);
  assert.match(store, /CardBackReviewPending = "pending"/);
  assert.match(store, /VALUES\([\s\S]*\$status, '', NULL, NULL\)/);
  assert.match(store, /WHERE cb\.review_status=\$approved/);
  assert.match(store, /GetCardBackGalleryPage/);
  assert.match(store, /LoadOwnedCardBacks/);
  assert.match(models, /bool PubliclyListed,[\s\S]*string ReviewStatus,[\s\S]*string ReviewReason/);
});

test("旧版审核消息返回关闭状态并且管理员页面没有审核入口", () => {
  assert.match(bridge, /case "MsgCardBackReviewQueue":\s*case "MsgReviewCardBack":\s*Send\([^\n]*result = false, canReview = false/);
  assert.doesNotMatch(bridge, /_playerDataStore\.ReviewCardBack\(/);
  assert.doesNotMatch(main, /CardBackReviewPanel|cardBackReview/);
});
