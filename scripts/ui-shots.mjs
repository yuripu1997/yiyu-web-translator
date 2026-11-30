// 截图弹窗与设置页（浅色/深色）。node scripts/ui-shots.mjs
import { chromium } from "playwright-core";
import { mkdtemp, mkdir } from "node:fs/promises"; import { tmpdir, homedir } from "node:os"; import { join } from "node:path";
const exe = process.env.CHROME_BIN || join(homedir(), "Library/Caches/ms-playwright/chromium-1228/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const dist = join(process.cwd(), "dist");
const out = "test-results/ui";
await mkdir(out, { recursive: true });
const ctx = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), "yy-")), {
  executablePath: exe, headless: false, ignoreDefaultArgs: ["--disable-extensions", "--headless"],
  args: ["--headless=new", `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, "--proxy-server=http://127.0.0.1:7890"],
  deviceScaleFactor: 2, locale: "zh-CN",
});
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent("serviceworker");
await new Promise((r) => setTimeout(r, 1200));
const id = new URL(sw.url()).host;
const errors = [];
for (const p of ctx.pages()) await p.close().catch(() => {});
// 旧版设置，验证迁移
await sw.evaluate(() => chrome.storage.local.set({ settings: {
  provider: "alibaba", activeProfileId: "p2", targetLang: "zh",
  profiles: [{ id: "p1", provider: "mymemory", name: "MyMemory · 默认", config: {} }, { id: "p2", provider: "alibaba", name: "阿里云 · 默认", config: { alibabaAccessKeyId: "LTAI5tTestKey0001", alibabaAccessKeySecret: "secret" } }],
} }));
for (const scheme of ["light", "dark"]) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${scheme}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`${scheme}: ${m.text()}`));
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width: 340, height: 420 });
  await page.goto(`chrome-extension://${id}/popup.html`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/popup-${scheme}.png`, fullPage: true });
  await page.setViewportSize({ width: 1100, height: 820 });
  for (const section of ["general", "services", "style", "shortcuts", "sites", "advanced", "about"]) {
    await page.goto(`chrome-extension://${id}/options.html#${section}`);
    await page.waitForTimeout(400);
    if (scheme === "dark" && !["services", "style"].includes(section)) continue;
    await page.screenshot({ path: `${out}/options-${section}-${scheme}.png`, fullPage: true });
  }
  await page.close();
}
console.log(JSON.stringify(await sw.evaluate(() => chrome.storage.local.get("settings").then(({ settings }) => ({ v: settings.schemaVersion, keys: Object.keys(settings).slice(0, 8) })))));
console.log(errors.length ? errors : "no page errors");
await ctx.close();
