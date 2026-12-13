import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright-core";

const browserPath = [
  process.env.GRANDUMI_BROWSER_EXECUTABLE,
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  chromium.executablePath(),
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(p => p && existsSync(p));

test("竖屏满场横置时费用、贴咚保持正向，力量在卡框下方，攻防标记不越界", async t => {
  if (!browserPath) return t.skip("未找到可用的浏览器");
  const css = readFileSync(new URL("../src/components/game/PortraitBoard.module.css", import.meta.url), "utf8")
    .replaceAll(/:global\(([^)]+)\)/g, "$1");
  const browser = await chromium.launch({ executablePath: browserPath });
  t.after(() => browser.close());
  const page = await browser.newPage();
  // 复现 CardItem 动画结束时的坐标系，父层负责攻防标记，牌内数字随卡牌旋转。
  const slot = `<div><div data-battle-card-id="角色">
    <span data-battle-target-marker="under-attack">被攻击</span>
    <div data-card-item data-tapped>
      <span data-card-cost>10</span><span data-attached-don="1">DONx1</span>
      <span data-card-power>13,000</span>
      <span data-once-per-turn-ready>↻ 1</span>
    </div>
  </div></div>`;
  await page.setContent(`<style>
    * { box-sizing: border-box }
    body { font: bold 12px Arial; margin: 0 }
    [data-zone] > div { display: flex; align-items: center; height: 100% }
    [data-battle-card-id], [data-card-item] { position: relative }
    [data-card-item] { transform: rotate(90deg); overflow: hidden }
    span { position: absolute; white-space: nowrap }
    [data-battle-target-marker] { left: 50%; translate: -50% 0 }
    [data-once-per-turn-ready] { width: 23px; translate: 0 -50% }
    ${css}
  </style><section class="player" style="display:block">
    <div data-zone="field">${slot.repeat(5)}</div>
  </section>`);
  for (const [width, height] of [[306, 45], [346, 58], [346, 75], [376, 89]]) {
    const issues = await page.evaluate(([w, h]) => {
      const field = document.querySelector('[data-zone="field"]');
      field.style.width = (w + 2) + "px";
      field.style.height = (h + 2) + "px";
      const rect = node => node.getBoundingClientRect();
      const errors = [];
      for (const slot of field.children) {
        const bounds = rect(slot);
        const art = rect(slot.querySelector("[data-card-item]"));
        const badges = Array.from(slot.querySelectorAll("span"));
        for (const [i, el] of badges.entries()) {
          const b = rect(el);
          if (b.left < bounds.left - 1 || b.right > bounds.right + 1 ||
              b.top < bounds.top - 1 || b.bottom > bounds.bottom + 1) errors.push(el.textContent + "越界");
          if (el.hasAttribute("data-card-power") && b.top <= art.bottom) errors.push("力量遮挡卡面");
          if (el.matches("[data-card-power],[data-card-cost],[data-attached-don]") && getComputedStyle(el).rotate !== "-90deg")
            errors.push(el.textContent + "未抵消横置旋转");
          for (const prev of badges.slice(0, i).map(rect)) {
            if (Math.min(prev.right, b.right) > Math.max(prev.left, b.left) + 0.5 &&
                Math.min(prev.bottom, b.bottom) > Math.max(prev.top, b.top) + 0.5)
              errors.push(el.textContent + "与其他标记重叠");
          }
        }
      }
      return errors;
    }, [width, height]);
    assert.deepEqual(issues, [], `牌行 ${width}×${height} 的横置标记异常`);
  }
});
