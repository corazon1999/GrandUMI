import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { backendBaseUrl } from "../src/lib/backendBaseUrl.ts";

test("测试服统计代理在回环请求和转发域名下均使用测试后端", async () => {
  const previous = process.env.CARD_BACK_API_URL;
  const unit = await readFile(
    new URL("../../ops/server/grandumi-test-frontend.service", import.meta.url),
    "utf8",
  );
  const configured = unit.match(/^Environment=CARD_BACK_API_URL=(.+)$/m)?.[1].trim();
  assert.equal(configured, "http://127.0.0.1:8081");
  try {
    process.env.CARD_BACK_API_URL = configured;
    assert.equal(backendBaseUrl(new Request("http://localhost:3001/api/meta-stats")), configured);
    delete process.env.CARD_BACK_API_URL;
    const proxied = new Request("http://localhost:3001/api/meta-stats", {
      headers: { "x-forwarded-host": "test.grand-umi.com" },
    });
    assert.equal(backendBaseUrl(proxied), configured);
  } finally {
    if (previous === undefined) delete process.env.CARD_BACK_API_URL;
    else process.env.CARD_BACK_API_URL = previous;
  }
});
