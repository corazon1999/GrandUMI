import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { normalizeQq } from "../src/lib/qqNumber.mjs";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("登录和后台不再提供 QQ 白名单入口", async () => {
  const [login, admin, protocol, types] = await Promise.all([
    read("../src/components/home/LoginPanel.tsx"),
    read("../src/components/home/AdminPanel.tsx"),
    read("../src/net/HomeProtocol.ts"),
    read("../src/types/net.ts"),
  ]);

  assert.doesNotMatch(login, /needsQqBinding|login-qq|White[Ll]ist/);
  assert.doesNotMatch(admin, /White[Ll]ist|白名单/);
  assert.doesNotMatch(protocol, /MsgQqWhitelist|needsQqBinding/);
  assert.doesNotMatch(types, /MsgQqWhitelist|needsQqBinding/);
  assert.match(login, /HomeRequest\.login\(normalizedAccount, password/);
  assert.match(admin, /HomeRequest\.setAdminPlayerQq\(/);
});

test("可选的 QQ 绑定保留号码校验", () => {
  assert.equal(normalizeQq(" １２３４５ "), "12345");
  assert.throws(() => normalizeQq("1234"), /纯数字/);
  assert.throws(() => normalizeQq(9_999_999_999_999_999), /安全整数/);
});

test("各环境的新后端均停用名单准入和同步路由", async () => {
  const [program, bridge] = await Promise.all([
    read("../../服务端WebSocket/Program.cs"),
    read("../../服务端WebSocket/WebSocketBridge.cs"),
  ]);
  assert.match(program, /new QqAccessStore\([\s\S]*?requiresWhitelist: false\)/);
  assert.doesNotMatch(program, /QqWhitelistSyncHttpEndpoint\.Map/);
  assert.doesNotMatch(bridge, /MsgQqWhitelistImport|QqBootstrapAccount/);
  assert.match(bridge, /allowUnverifiedAccountClaim: false/);
});

test("独立管理站按管理员账号和密码验证，仍支持 QQ 反查", async () => {
  const [data, program] = await Promise.all([
    read("../../admin-web/AdminData.cs"),
    read("../../admin-web/Program.cs"),
  ]);
  assert.match(data, /AdministratorPolicy\.IsAuthorized\(account\)/);
  assert.match(data, /hasher\.VerifyHashedPassword/);
  assert.match(data, /new QqAccessStore\(authority, requiresWhitelist: false\)/);
  assert.doesNotMatch(data, /CheckNewGameAccess|shared_qq_whitelist_members/);
  assert.match(program, /SearchAccountsForAdmin/);
  assert.doesNotMatch(program, /QqCurrentlyWhitelisted/);
});
