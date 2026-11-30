// 用浏览器把 assets/brand/icon.svg 渲染成各尺寸 PNG。16px 使用专门对齐像素网格的简化版。
import { chromium } from "playwright-core";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const exe = process.env.CHROME_BIN || join(homedir(), "Library/Caches/ms-playwright/chromium-1228/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const main = await readFile(join(root, "assets/brand/icon.svg"), "utf8");
const small = await readFile(join(root, "assets/brand/icon-16.svg"), "utf8");
await mkdir(join(root, "icons"), { recursive: true });

const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage();
async function render(svg, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
for (const size of [16, 32, 48, 128]) {
  await writeFile(join(root, `icons/icon${size}.png`), await render(size === 16 ? small : main, size));
}
await writeFile(join(root, "assets/brand/icon-512.png"), await render(main, 512));
await browser.close();
console.log("icons written");
