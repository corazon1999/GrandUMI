import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("登录交给浏览器密码管理器并移除旧版保存的明文密码", async () => {
  const source = await readSource("../src/components/home/LoginPanel.tsx");
  const home = await readSource("../src/components/home/GuestHome.tsx");

  assert.match(source, /autoComplete="username"/);
  assert.match(source, /autoComplete=\{confirmNewPassword \? "new-password" : "current-password"\}/);
  assert.doesNotMatch(source, /(?:localStorage|sessionStorage)\.setItem\(|indexedDB\./);
  assert.match(home, /key\.startsWith\("grandumi_password:"\)\) localStorage\.removeItem\(key\)/);
});

test("选择密码必须经过玩家确认，仅在登录成功后请求浏览器保存", async () => {
  const source = await readSource("../src/components/home/LoginPanel.tsx");
  assert.match(source, /password: true, mediation: "required", signal: request\.signal/);
  assert.match(source, /if \(login\.result\) \{\s*void offerToSavePassword\(submitted\)/);
  assert.match(source, /autoComplete="on"/);
  assert.match(source, /new FormData\(event\.currentTarget\)/);
});

test("密码框提供可访问的显示隐藏按钮", async () => {
  const source = await readSource("../src/components/home/LoginPanel.tsx");

  assert.match(source, /type=\{showPassword \? "text" : "password"\}/);
  assert.match(source, /aria-label=\{label\(showPassword \? "hidePassword" : "showPassword"\)\}/);
  assert.match(source, /aria-pressed=\{showPassword\}/);
  assert.match(source, /onClick=\{\(\) => setShowPassword\(\(visible\) => !visible\)\}/);
});
