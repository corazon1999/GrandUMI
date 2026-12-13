import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";

test("管理站取消过期查询并区分写入结果待核对", async () => {
  const code = fs.readFileSync(new URL("../../admin-web/wwwroot/app.js",import.meta.url),"utf8");
  const api = vm.runInNewContext(code.slice(code.indexOf("const pageQueries"),code.indexOf("function nav("))+
    ";({api,cancelPageQueries,pageQueries})",{
      fetch:(_,o)=>new Promise((resolve,reject)=>o.signal.addEventListener("abort",()=>reject(Error("取消")))),
      AbortController, clearTimeout, setTimeout:fn=>setTimeout(fn,15),
    });
  const task=api.api("work/status");
  api.cancelPageQueries();
  await assert.rejects(task,/取消/);
  await assert.rejects(api.api("work/record",{}),/核对操作记录/);
  assert.equal(api.pageQueries.size,0);
});
