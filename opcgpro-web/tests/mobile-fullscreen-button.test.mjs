import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("电脑与手机对局均显示安全区内的全屏按钮", async () => {
  const [button, route] = await Promise.all([
    read("src/components/game/MobileFullscreenButton.tsx"),
    read("src/components/home/LayoutPreviewRoute.tsx"),
  ]);

  assert.match(route, /<MobileFullscreenButton \/>/);
  assert.doesNotMatch(route, /isPhonePortrait && <MobileFullscreenButton \/>/);
  assert.match(button, /h-12 w-12/);
  assert.match(button, /var\(--layout-safe-right, env\(safe-area-inset-right\)\)/);
  assert.match(button, /var\(--layout-safe-top, env\(safe-area-inset-top\)\)/);
  assert.match(button, /aria-label=\{label\}/);
});

test("全屏按钮支持标准 API、WebKit API 和 iPhone 主屏幕降级说明", async () => {
  const [button, layout, manifest] = await Promise.all([
    read("src/components/home/MobileDisplay.tsx"),
    read("src/app/layout.tsx"),
    read("src/app/manifest.ts"),
  ]);

  assert.match(button, /root\.requestFullscreen/);
  assert.match(button, /root\.webkitRequestFullscreen/);
  assert.match(button, /document\.exitFullscreen/);
  assert.match(button, /webkitExitFullscreen/);
  assert.match(button, /添加到主屏幕/);
  assert.match(button, /display-mode: standalone/);
  assert.match(layout, /appleWebApp:[\s\S]*capable: true/);
  assert.match(manifest, /display: "fullscreen"/);
});

test("iPhone 降级提示在旋转画布门户中仍可强制关闭", async () => {
  const [button, modal, display] = await Promise.all([
    read("src/components/game/MobileFullscreenButton.tsx"),
    read("src/components/ui/Modal.tsx"),
    read("src/components/home/MobileDisplay.tsx"),
  ]);

  assert.match(modal, /layerClassName = "z-50"/);
  assert.match(modal, /pointer-events-none fixed inset-0 h-dvh \$\{layerClassName\}/);
  assert.match(modal, /pointer-events-auto absolute inset-0/);
  assert.match(display, /layerClassName="z-\[11000\]"/);
  assert.match(button, /helpOpen \|\|/);
  assert.match(display, /onClose=\{closeHelp\}/);
  assert.match(display, /onClick=\{closeHelp\}/);
  assert.match(display, /min-h-12 w-full/);
  assert.match(display, /我知道了/);
});

test("跨版本桌面应用从站点根入口启动，安装图标尺寸与清单一致", async () => {
  const { default: manifest } = await import("../src/app/manifest.ts");
  const app = manifest();
  assert.equal(app.id, "/");
  assert.equal(app.start_url, "/");
  assert.equal(app.scope, "/");
  for (const size of [180, 192, 512]) {
    const file = `grandumi-${size}.png`;
    const data = await readFile(new URL("../public/" + file, import.meta.url));
    assert.equal(data.readUInt32BE(16), size);
    assert.equal(data.readUInt32BE(20), size);
    if (size === 180) assert.match(await read("src/app/layout.tsx"), /grandumi-180\.png/);
    else assert.ok(app.icons.some(icon => icon.src === "./" + file && icon.sizes === `${size}x${size}`));
  }
});
