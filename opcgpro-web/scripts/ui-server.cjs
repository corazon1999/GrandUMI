// 网页入口与各版 Next 进程共用此入口。对局 WebSocket 始终由现有 Nginx 直接转发。
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const { createRequire } = require("node:module");

const versionPattern = /^[a-f0-9]{40}$/;
const noCache = { "Cache-Control": "private, no-store", "CDN-Cache-Control": "no-store" };

function currentVersion(state, baseline) {
  try {
    const active = fs.readFileSync(path.join(state, "active"), "utf8").trim();
    if (!versionPattern.test(active)) throw new Error("网页入口版本文件无效");
    return active;
  } catch (error) {
    if (error.code === "ENOENT") return baseline;
    throw error;
  }
}

function forward(socketPath, req, res) {
  const upstream = http.request({ socketPath, path: req.url, method: req.method, headers: req.headers }, reply => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.on("error", () => res.destroy());
    reply.pipe(res);
  });
  res.on("close", () => upstream.destroy());
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(503, noCache);
    res.end();
  });
  req.pipe(upstream);
}

function gateway({ baseline, state, socketFor, render }) {
  return async (req, res) => {
    try {
      const pathname = req.url.split("?", 1)[0];
      const active = () => currentVersion(state, baseline);
      if (pathname === "/ui-version.json") {
        res.writeHead(200, { ...noCache, "Content-Type": "application/json" });
        return res.end(JSON.stringify({ baseline, active: active() }));
      }
      if (/^\/(?:$|(?:home|game|deck-editor|loading|spectate|recover)\/?$|replay\/[^/]+\/?$)/.test(pathname)) {
        res.writeHead(307, { ...noCache, Location: "/ui/" + active() + (pathname === "/" ? req.url.replace("/", "/home") : req.url) });
        return res.end();
      }
      if (pathname.startsWith("/ui/")) {
        const version = pathname.split("/")[2];
        if (!versionPattern.test(version)) { res.writeHead(404, noCache); return res.end(); }
        // 刷新或打开收藏的首页时使用当前版本，即使旧构建已经回收。
        // 站内导航、预取和对局继续使用原版本的组件与资源。
        if (req.method === "GET" && /^\/ui\/[a-f0-9]{40}\/home\/?$/.test(pathname)
            && !req.headers.rsc && !req.headers["next-router-prefetch"]
            && (req.headers["sec-fetch-dest"] === "document"
              || (!req.headers["sec-fetch-dest"] && req.headers.accept?.includes("text/html")))) {
          const current = active();
          if (version !== current) {
            res.writeHead(307, { ...noCache, Location: req.url.replace(version, current) });
            return res.end();
          }
        }
        if (version !== baseline) {
          if (!fs.existsSync(path.join(state, "available", version))) { res.writeHead(404, noCache); return res.end(); }
          return forward(socketFor(version), req, res);
        }
      } else {
        // 未版本化的公开资源和既有 API 地址继续由当前完整部署提供。
        req.url = "/ui/" + baseline + req.url;
      }
      await render(req, res);
    } catch (error) {
      console.error("网页请求处理失败", error.message);
      if (!res.headersSent) res.writeHead(503, noCache);
      res.end();
    }
  };
}

async function prepareRenderer() {
  const config = JSON.parse(fs.readFileSync(".next/required-server-files.json", "utf8")).config;
  const baseline = (config.basePath || "").split("/")[2];
  if (!versionPattern.test(baseline)) throw new Error("请先构建带网页版本号的基线");
  // Next 的路由层会从工作目录再次读取 next.config.ts，复用构建时的版本。
  process.env.GRANDUMI_UI_BUILD = baseline;
  const next = createRequire(path.resolve("package.json"))("next");
  const app = next({ dev: false, dir: process.cwd(), conf: config, hostname: "127.0.0.1" });
  await app.prepare();
  return { baseline, render: app.getRequestHandler() };
}

async function start() {
  const { baseline, render } = await prepareRenderer();
  if (process.argv[2] === "worker") {
    if (process.env.LISTEN_PID !== String(process.pid) || process.env.LISTEN_FDS !== "1") throw new Error("缺少网页版本监听套接字");
    let idleTimer;
    let inFlight = 0;
    const scheduleIdle = () => {
      if (!inFlight) idleTimer = setTimeout(() => server.close(), 90000);
    };
    const server = http.createServer((req, res) => {
      clearTimeout(idleTimer);
      inFlight++;
      res.once("close", () => { inFlight--; scheduleIdle(); });
      Promise.resolve(render(req, res)).catch(() => res.destroy());
    });
    server.on("close", () => process.exit(0));
    server.listen({ fd: 3 }, scheduleIdle);
    return;
  }
  const environment = process.argv[2];
  if (!["test", "production"].includes(environment)) throw new Error("网页环境无效");
  const state = path.join("/var/lib/grandumi-ui", environment, "baselines", baseline);
  const socketFor = version => "/run/grandumi-ui/" + environment + "-" + version + ".sock";
  http.createServer(gateway({ baseline, state, socketFor, render })).listen(Number(process.argv[3]), "127.0.0.1");
}

module.exports = { gateway, prepareRenderer };
if (require.main === module) start().catch(error => { console.error("网页启动失败", error); process.exit(1); });
