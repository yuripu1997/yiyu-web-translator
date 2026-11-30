// 真实网站 E2E：加载 dist 扩展，按引擎 × 站点翻译，记录覆盖率、状态、耗时与截图。
// 用法：node scripts/e2e-sites.mjs [--engines google,microsoft,alibaba] [--only wiki,mdn] [--headed]
// 阿里云需要环境变量 ALIBABA_AK_ID / ALIBABA_AK_SECRET；代理使用 HTTPS_PROXY。
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// 读取本地 .env（不入库）里的密钥
if (existsSync(join(root, ".env"))) {
  for (const line of (await readFile(join(root, ".env"), "utf8")).split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}
const dist = join(root, "dist");
const outDir = join(root, "test-results", "e2e");
const exe = process.env.CHROME_BIN || join(homedir(), "Library/Caches/ms-playwright/chromium-1228/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const args = Object.fromEntries(process.argv.slice(2).map((arg, i, all) => (arg.startsWith("--") ? [arg.slice(2), all[i + 1]?.startsWith("--") ? true : all[i + 1] ?? true] : [])).filter((entry) => entry.length));

export const SITES = [
  { id: "wiki", url: "https://en.wikipedia.org/wiki/Machine_translation", kind: "百科长文" },
  { id: "arxiv", url: "https://arxiv.org/abs/1706.03762", kind: "论文摘要" },
  { id: "mdn", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Introduction", kind: "技术文档" },
  { id: "react", url: "https://react.dev/learn/thinking-in-react", kind: "SPA 文档" },
  { id: "github", url: "https://github.com/facebook/react", kind: "代码托管" },
  { id: "github-issue", url: "https://github.com/microsoft/vscode/issues/1", kind: "Issue 讨论" },
  { id: "bbc", url: "https://www.bbc.com/news", kind: "新闻首页" },
  { id: "hn", url: "https://news.ycombinator.com/", kind: "社区列表" },
  { id: "hn-item", url: "https://news.ycombinator.com/item?id=8863", kind: "评论树" },
  { id: "medium", url: "https://medium.com/@karpathy/software-2-0-a64152b37c35", kind: "博客" },
  { id: "bugcrowd", url: "https://bugcrowd.com/engagements/openai", kind: "曾反馈问题" },
  { id: "hackerone", url: "https://hackerone.com/opportunities/all", kind: "曾反馈问题" },
  { id: "nhk", url: "https://www3.nhk.or.jp/news/", kind: "日文→中文" },
  { id: "zh", url: "https://zh.wikipedia.org/wiki/机器翻译", kind: "同语言跳过" },
];

function engineSettings(engine) {
  const base = { schemaVersion: 2, targetLang: "zh-CN", fallback: false, floatingBall: true, cache: false, debug: true };
  if (engine === "alibaba") {
    // 阿里云按字符计费，测试时开缓存避免重复消耗
    return {
      ...base,
      activeService: "ali",
      services: [{ id: "ali", type: "alibaba", name: "阿里云", config: { accessKeyId: process.env.ALIBABA_AK_ID, accessKeySecret: process.env.ALIBABA_AK_SECRET } }],
    };
  }
  return { ...base, activeService: engine };
}

async function launch() {
  // manifest 引用的页面缺失时 Chrome 会拒绝加载整个扩展
  for (const page of ["popup.html", "options.html", "sw.js"]) {
    if (!existsSync(join(dist, page))) throw new Error(`dist/${page} missing — run npm run build first`);
  }
  const profile = await mkdtemp(join(tmpdir(), "yiyu-e2e-"));
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: exe,
    headless: false,
    ignoreDefaultArgs: ["--disable-extensions", "--headless"],
    args: [
      ...(args.headed ? [] : ["--headless=new"]),
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      ...(proxy ? [`--proxy-server=${proxy}`] : []),
      "--lang=zh-CN",
    ],
    viewport: { width: 1280, height: 860 },
    locale: "zh-CN",
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 15000 });
  await new Promise((resolve) => setTimeout(resolve, 800));
  return { context, worker };
}

async function tabState(worker) {
  return worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true });
    return chrome.tabs.sendMessage(tab.id, { type: "yy:state" }, { frameId: 0 }).catch((error) => ({ error: String(error) }));
  });
}

async function send(worker, type, extra = {}) {
  // 与弹窗一样经由后台转发：后台负责注入、发给顶层文档并广播给子框架
  return worker.evaluate(async ({ type, extra }) => {
    const [tab] = await chrome.tabs.query({ active: true });
    if (type === "yy:state") return chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 });
    return self.__yyCommand(tab.id, { type, ...extra });
  }, { type, extra });
}

/** 页面上「看得见的正文」：没有被我们翻译、也不是目标语言的段落，用来估计覆盖率。 */
async function coverage(page) {
  return page.evaluate(() => {
    // 只统计已经滚动到过的区域（译语按可视区懒翻译）
    const seenBottom = window.__yyMaxScroll + window.innerHeight;
    const blocks = [...document.querySelectorAll("p, li, h1, h2, h3, h4, td, dd, blockquote, figcaption")]
      .filter((el) => {
        if (el.closest("yy-t, yy-ui, pre, code, nav, footer, [aria-hidden='true'], script, style")) return false;
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) return false;
        if (rect.top + window.scrollY > seenBottom) return false;
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join("") + (el.firstElementChild?.tagName === "A" ? "" : "");
        const text = (el.innerText || "").replace(/\s+/g, " ").trim();
        return text.length > 24 && /[a-zA-Z぀-ヿ]{3}/.test(text) && own.trim().length > 0;
      })
      .filter((el) => !el.parentElement?.closest("p, li, td, dd, blockquote"));
    const translated = blocks.filter((el) => el.querySelector(":scope yy-t") || el.nextElementSibling?.tagName === "YY-T" || el.closest("[data-yy-hide]"));
    const missing = blocks.filter((el) => !translated.includes(el)).slice(0, 5).map((el) => el.innerText.slice(0, 90));
    const yt = [...document.querySelectorAll("yy-t")];
    return {
      blocks: blocks.length,
      covered: translated.length,
      ratio: blocks.length ? Math.round((translated.length / blocks.length) * 100) : null,
      yyT: yt.length,
      done: yt.filter((el) => !el.hasAttribute("data-state")).length,
      loading: yt.filter((el) => el.getAttribute("data-state") === "loading").length,
      error: yt.filter((el) => el.getAttribute("data-state") === "error").length,
      codeTouched: [...document.querySelectorAll("pre yy-t, code yy-t")].length,
      missing,
      sample: yt.filter((el) => !el.hasAttribute("data-state")).slice(0, 3).map((el) => el.textContent.slice(0, 80)),
    };
  });
}

/** 恢复检查：静态段落的文字与翻译前一致，且没有残留标记（页面自身的动态变化不计）。 */
async function domSnapshot(page) {
  return page.evaluate(() => [...document.querySelectorAll("p, h1, h2, h3, li")]
    .slice(0, 400)
    .map((el) => el.textContent.replace(/\s+/g, " ").trim())
    .filter((text) => text.length > 20));
}

function restoreDiff(before, after) {
  const now = new Set(after);
  return before.filter((text) => !now.has(text)).length;
}

async function runSite(context, worker, site, engine) {
  const page = await context.newPage();
  const result = { site: site.id, kind: site.kind, url: site.url, engine };
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && /yiyu|译语|content\.js/i.test(msg.text())) consoleErrors.push(msg.text().slice(0, 200));
  });
  page.on("pageerror", (error) => {
    if (/content\.js/.test(error.stack || "")) consoleErrors.push(String(error).slice(0, 200));
  });
  try {
    await page.goto(site.url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(3500);
    await page.bringToFront();
    result.title = (await page.title()).slice(0, 80);
    const beforeLen = await domSnapshot(page);
    await page.screenshot({ path: join(outDir, `${site.id}-${engine}-0-original.png`) });

    const t0 = Date.now();
    const started = await send(worker, "yy:start");
    result.started = Boolean(started?.ok);
    // 首屏出现第一条译文的时间
    let firstAt = null;
    let state = null;
    for (let i = 0; i < 120; i += 1) {
      await page.waitForTimeout(250);
      if (firstAt === null && (await page.locator("yy-t:not([data-state])").count()) > 0) firstAt = Date.now() - t0;
      state = (await tabState(worker))?.state;
      if (i > 8 && state && state.status !== "translating") break;
    }
    result.firstMs = firstAt;
    result.viewportMs = Date.now() - t0;
    await page.screenshot({ path: join(outDir, `${site.id}-${engine}-1-translated.png`) });

    // 向下滚动，验证滚动到哪翻到哪
    for (let i = 0; i < 6; i += 1) {
      await page.mouse.wheel(0, 1400);
      await page.waitForTimeout(700);
    }
    await page.evaluate(() => { window.__yyMaxScroll = window.scrollY; });
    for (let i = 0; i < 60; i += 1) {
      state = (await tabState(worker))?.state;
      if (state && state.status !== "translating") break;
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(outDir, `${site.id}-${engine}-2-scrolled.png`) });
    result.state = state;
    result.coverage = await coverage(page);

    // 仅译文模式
    await send(worker, "yy:set-mode", { mode: "translation" });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(outDir, `${site.id}-${engine}-3-translation-only.png`) });
    await send(worker, "yy:set-mode", { mode: "bilingual" });

    // 恢复原文，检查 DOM 是否干净
    await send(worker, "yy:restore");
    await page.waitForTimeout(500);
    result.restore = await page.evaluate(() => ({
      yyT: document.querySelectorAll("yy-t").length,
      hidden: document.querySelectorAll("[data-yy-hide]").length,
      modeAttr: document.documentElement.getAttribute("data-yy-mode"),
    }));
    result.restore.changedParagraphs = restoreDiff(beforeLen, await domSnapshot(page));
    result.restore.leftovers = await page.evaluate(() => document.querySelectorAll("[data-yy-hide], yy-t").length
      + [...document.querySelectorAll("p, li, h1, h2, h3")].filter((el) => el.childNodes.length && [...el.childNodes].every((n) => n.nodeType === 3 && n.nodeValue === "")).length);
    result.consoleErrors = consoleErrors;
  } catch (error) {
    result.error = String(error).slice(0, 300);
  } finally {
    await page.close().catch(() => {});
  }
  return result;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const engines = String(args.engines || "google,microsoft").split(",");
  const only = args.only ? String(args.only).split(",") : null;
  const sites = SITES.filter((site) => !only || only.includes(site.id));
  const { context, worker } = await launch();
  const results = [];
  for (const engine of engines) {
    if (engine === "alibaba" && !process.env.ALIBABA_AK_ID) {
      console.log("skip alibaba: ALIBABA_AK_ID not set");
      continue;
    }
    await worker.evaluate(async (settings) => chrome.storage.local.set({ settings }), engineSettings(engine));
    for (const site of sites) {
      const result = await runSite(context, worker, site, engine);
      results.push(result);
      const c = result.coverage || {};
      console.log(`${engine.padEnd(9)} ${site.id.padEnd(13)} status=${result.state?.status ?? result.error ?? "?"} translated=${result.state?.translated ?? "-"} failed=${result.state?.failed ?? "-"} cover=${c.covered ?? "-"}/${c.blocks ?? "-"} (${c.ratio ?? "-"}%) first=${result.firstMs ?? "-"}ms restore=${JSON.stringify(result.restore)}`);
      if (c.missing?.length) console.log("    missing:", c.missing.slice(0, 3).map((t) => t.slice(0, 60)));
      if (result.consoleErrors?.length) console.log("    errors:", result.consoleErrors);
    }
  }
  await writeFile(join(outDir, "results.json"), JSON.stringify(results, null, 2));
  await context.close();
}

await main();
