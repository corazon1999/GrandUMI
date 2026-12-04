import assert from "node:assert/strict";

const [port, grantId, changeId] = process.argv.slice(2);
const password = process.env.GRANDUMI_FIXTURE_PLAYER_PASSWORD;

async function player(account, action) {
  const socket = new WebSocket("ws://127.0.0.1:" + port + "/ws");
  const messages = [];
  socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
  async function expect(proto) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const index = messages.findIndex((message) => message.proto === proto);
      if (index >= 0) return messages.splice(index, 1)[0];
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("未收到协议回包 " + proto);
  }
  function send(proto, fields = {}) {
    socket.send(JSON.stringify({ proto, ...fields }));
  }
  try {
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("隔离游戏服 WebSocket 无法连接")), { once: true });
    });
    send("MsgSecret");
    assert.equal((await expect("MsgSecret")).result, true);
    send("MsgLogin", { account, password, intent: "signIn" });
    assert.equal((await expect("MsgLogin")).result, true);
    const { notices } = await expect("MsgSeasonTitleNotices");
    await action(notices, async (id) => {
      send("MsgAckSeasonTitleNotice", { id });
      return (await expect("MsgSeasonTitleNotices")).notices;
    });
  } finally {
    socket.close();
  }
}

await player("sail_078", async (notices, acknowledge) => {
  assert.deepEqual(notices, []);
  assert.deepEqual(await acknowledge(grantId), []);
});
await player("sail_021", async (notices, acknowledge) => {
  assert.deepEqual(notices, [
    { id: grantId, title: "云赛事冠军 I", previousTitle: null },
    { id: changeId, title: "云赛事冠军 II", previousTitle: "云赛事冠军 I" },
  ]);
  assert.deepEqual((await acknowledge(grantId)).map((notice) => notice.id), [changeId]);
  assert.deepEqual(await acknowledge(changeId), []);
});
await player("sail_021", async (notices) => assert.deepEqual(notices, []));
