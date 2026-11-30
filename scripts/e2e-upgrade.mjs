// 升级路径 E2E：用旧版（0.1.x）建立用户数据 → 原地替换为新版文件 → 重启浏览器（对应用户在扩展页点「重新加载」）
// → 检查设置迁移、弹窗、翻译、设置页服务测试都正常。
// 用法：node scripts/e2e-upgrade.mjs <旧版目录>
import { chromium } from "playwright-core";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";

const exe = process.env.CHROME_BIN || join(homedir(), "Library/Caches/ms-playwright/chromium-1228/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const oldBuild = process.argv[2];
const newBuild = join(process.cwd(), "dist");
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || "http://127.0.0.1:7890";
const extDir = await mkdtemp(join(tmpdir(), "yy-ext-"));
const profile = await mkdtemp(join(tmpdir(), "yy-prof-"));
const results = [];
const errors = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);

const launch = () => chromium.launchPersistentContext(profile, {
  executablePath: exe,
  headless: false,
  ignoreDefaultArgs: ["--disable-extensions", "--headless"],
  args: ["--headless=new", `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, `--proxy-server=${proxy}`],
  viewport: { width: 1200, height: 800 },
});

async function workerOf(context) {
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 15000 });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  return worker;
}

const WIKI = "https://en.wikipedia.org/wiki/Machine_translation";

// ---------- 1. 旧版 ----------
await cp(oldBuild, extDir, { recursive: true });
let ctx = await launch();
let sw = await workerOf(ctx);
const id = new URL(sw.url()).host;
check("旧版已加载", /^0\.1\./.test(await sw.evaluate(() => chrome.runtime.getManifest().version)));
await sw.evaluate(() => chrome.storage.local.set({ settings: {
  provider: "alibaba", activeProfileId: "p1", targetLang: "zh", displayMode: "bilingual",
  profiles: [{ id: "p1", provider: "alibaba", name: "阿里云 · 默认", enabled: true, config: { alibabaAccessKeyId: "LTAIoldfakekey", alibabaAccessKeySecret: "fake" } }],
  neverTranslateDomains: "example.org",
} }));
await ctx.close();

// ---------- 2. 原地替换并重新加载 ----------
await rm(extDir, { recursive: true, force: true });
await cp(newBuild, extDir, { recursive: true });
ctx = await launch();
sw = await workerOf(ctx);
check("后台已是新版", (await sw.evaluate(() => chrome.runtime.getManifest().version)) === "0.2.0");
check("扩展 ID 不变（数据保留）", new URL(sw.url()).host === id);
const settings = await sw.evaluate(() => chrome.storage.local.get("settings").then(({ settings }) => settings));
check("设置迁移到 v2", settings?.schemaVersion === 2,
  `active=${settings?.activeService} services=${settings?.services?.map((s) => s.type).join(",")} never=${settings?.neverTranslate}`);

// ---------- 3. 弹窗 + 翻译 ----------
const page = await ctx.newPage();
page.on("pageerror", (e) => /content\.js/.test(e.stack || "") && errors.push(`page: ${e.message}`));
await page.goto(WIKI, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2000);
const tabId = await sw.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url)?.id, WIKI);
const popup = await ctx.newPage();
popup.on("pageerror", (e) => errors.push(`popup: ${e.message}`));
await popup.addInitScript(([tabId, url]) => {
  chrome.tabs.query = async () => [{ ...(await chrome.tabs.get(tabId)), url }];
}, [tabId, WIKI]);
await popup.setViewportSize({ width: 340, height: 440 });
await popup.goto(`chrome-extension://${id}/popup.html`);
await popup.waitForTimeout(1000);
const popupText = await popup.locator("body").innerText();
check("弹窗正常（没有“未知消息”）", !/未知消息/.test(popupText) && /翻译此页/.test(popupText), popupText.split("\n").slice(0, 3).join(" / "));
await popup.getByRole("button", { name: /翻译此页/ }).click();
// 阿里云 Key 是假的：应自动回退到 Google，并只提示一次
await page.waitForTimeout(9000);
const translated = await page.locator("yy-t:not([data-state])").count();
const statusLine = (await popup.locator(".status").innerText().catch(() => "")).trim();
check("翻译成功（阿里云不可用时自动回退）", translated > 10, `${translated} 段；弹窗：${statusLine}`);
await popup.screenshot({ path: "test-results/upgrade-popup.png" });

// ---------- 4. 设置页测试各服务 ----------
const options = await ctx.newPage();
options.on("pageerror", (e) => errors.push(`options: ${e.message}`));
await options.goto(`chrome-extension://${id}/options.html#services`);
await options.waitForTimeout(800);
for (const serviceId of ["google", "microsoft"]) {
  const response = await options.evaluate((serviceId) => chrome.runtime.sendMessage({ type: "yy:test-service", serviceId }), serviceId);
  check(`测试 ${serviceId}`, response?.ok, response?.ok ? `“${response.result.text}” ${response.result.ms}ms` : response?.error?.message);
}
const ali = await options.evaluate(() => chrome.runtime.sendMessage({ type: "yy:test-service", serviceId: "p1" }));
check("阿里云错误 Key 提示可读", !ali.ok && /AccessKey/.test(ali.error?.message || "") && !/string to sign/i.test(ali.error?.message || ""), ali.error?.message);
await options.getByRole("button", { name: /阿里云/ }).first().click();
await options.waitForTimeout(300);
await options.getByRole("button", { name: "测试", exact: true }).click();
await options.waitForTimeout(2500);
await options.screenshot({ path: "test-results/upgrade-options.png", fullPage: true });
const optionsText = await options.locator("body").innerText();
check("设置页显示阿里云错误原因", /AccessKey/.test(optionsText));

check("没有页面脚本错误", errors.length === 0, errors.join(" | "));
console.log(results.join("\n"));
await ctx.close();
await rm(extDir, { recursive: true, force: true });
process.exit(results.some((line) => line.startsWith("✗")) ? 1 : 0);
