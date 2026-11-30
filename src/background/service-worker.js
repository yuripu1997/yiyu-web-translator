import { getSettings, getService, migrateStoredSettings, normalizeSettings } from "../shared/settings.js";
import { MSG, PAGE_STATUS } from "../shared/messages.js";
import { translate, testService } from "./translator.js";
import { createCache } from "./cache.js";
import { listModels } from "./models.js";
import { recordUsage, getUsage } from "./usage.js";
import { applyProxy, proxySupported } from "./proxy.js";

const cache = createCache();
const inflight = new Map();
const tabStates = new Map();

const MENU = { page: "yy-page", selection: "yy-selection", input: "yy-input" };

function requestKey(sender, requestId) {
  return `${sender.tab?.id ?? "x"}:${sender.frameId ?? 0}:${sender.documentId ?? ""}:${requestId}`;
}

function errorOf(error) {
  return { code: String(error?.code || "ERROR"), message: String(error?.message || "操作失败") };
}

async function handleTranslate(message, sender) {
  const settings = await getSettings();
  const controller = new AbortController();
  const key = message.requestId ? requestKey(sender, message.requestId) : null;
  if (key) inflight.set(key, controller);
  try {
    const result = await translate(message.texts || [], settings, {
      from: message.from || settings.sourceLang,
      to: message.to || settings.targetLang,
      serviceId: message.serviceId,
      signal: controller.signal,
      cache,
      onUsage: (usage) => recordUsage(message.serviceId || settings.activeService, usage),
    });
    return { ok: true, ...result };
  } finally {
    if (key) inflight.delete(key);
  }
}

// ---------- 页面状态与角标 ----------

function updateBadge(tabId, state) {
  const text = state?.status === PAGE_STATUS.TRANSLATING ? "…" : state?.status === PAGE_STATUS.DONE && state.translated ? "译" : "";
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  if (text) chrome.action.setBadgeBackgroundColor({ tabId, color: "#2f54eb" }).catch(() => {});
  chrome.action.setBadgeTextColor?.({ tabId, color: "#ffffff" })?.catch?.(() => {});
}

chrome.tabs.onRemoved.addListener((tabId) => tabStates.delete(tabId));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  // 没有 tabs 权限时拿不到 info.url；页面开始加载即清空，新页面的内容脚本会重新上报
  if (info.status === "loading") {
    tabStates.delete(tabId);
    updateBadge(tabId, null);
  }
});

// ---------- 与内容脚本通信 ----------

function sendToFrame(tabId, message, frameId = 0) {
  return chrome.tabs.sendMessage(tabId, message, { frameId }).catch(() => null);
}

async function ensureContent(tabId) {
  const pong = await sendToFrame(tabId, { type: MSG.PING });
  if (pong?.ok) return true;
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
    return true;
  } catch {
    return false;
  }
}

/** 发给顶层文档并广播给所有子框架（子框架没有内容脚本时忽略）。 */
async function command(tabId, message) {
  if (!(await ensureContent(tabId))) {
    return { ok: false, error: { code: "UNSUPPORTED_PAGE", message: "浏览器不允许在此页面运行扩展" } };
  }
  const top = await sendToFrame(tabId, message, 0);
  if ([MSG.START, MSG.RESTORE, MSG.TOGGLE, MSG.RETRY, MSG.SET_MODE].includes(message.type)) {
    const frames = await chrome.webNavigation?.getAllFrames({ tabId }).catch(() => null);
    const childMessage = message.type === MSG.TOGGLE
      ? { type: top?.state?.status === PAGE_STATUS.IDLE ? MSG.RESTORE : MSG.START, fromTop: true }
      : { ...message, fromTop: true };
    for (const frame of frames || []) {
      if (frame.frameId !== 0) sendToFrame(tabId, childMessage, frame.frameId);
    }
  }
  return top || { ok: false, error: { code: "NO_RESPONSE", message: "页面没有响应，请刷新后重试" } };
}

// 供端到端测试从 Service Worker 里直接调用
self.__yyCommand = command;

// ---------- 菜单与快捷键 ----------

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU.page, title: "翻译此页 / 显示原文", contexts: ["page"] });
    chrome.contextMenus.create({ id: MENU.selection, title: "翻译“%s”", contexts: ["selection"] });
    chrome.contextMenus.create({ id: MENU.input, title: "翻译输入框内容", contexts: ["editable"] });
  });
}

/** 安装或升级后，给已经打开的网页注入新内容脚本（否则要用户逐个刷新页面）。 */
async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }).catch(() => []);
  await Promise.all(tabs.map((tab) => chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    files: ["content.js"],
  }).catch(() => {})));
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  createMenus();
  await migrateStoredSettings();
  await injectIntoOpenTabs();
  if (reason === "install") chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(createMenus);
// SW 每次被唤醒都重建菜单（chrome.contextMenus 的注册不会跨 SW 生命周期保留）

createMenus();
// 未打包扩展原地覆盖文件后，Chrome 不一定触发 onInstalled；后台每次启动都检查一次（已是 v2 时不写入）。
migrateStoredSettings().catch(() => {});
// 启动和设置变化时应用代理
getSettings().then(applyProxy).catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings?.newValue?.proxy) {
    applyProxy(normalizeSettings(changes.settings.newValue)).catch(() => {});
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === MENU.page) command(tab.id, { type: MSG.TOGGLE });
  if (info.menuItemId === MENU.selection) {
    command(tab.id, { type: MSG.TRANSLATE_SELECTION, text: info.selectionText || "" });
  }
  if (info.menuItemId === MENU.input) {
    command(tab.id, { type: MSG.TRANSLATE_INPUT });
  }
});

chrome.commands.onCommand.addListener(async (name, tab) => {
  const target = tab?.id ? tab : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!target?.id) return;
  if (name === "toggle-translate") command(target.id, { type: MSG.TOGGLE });
  if (name === "toggle-mode") command(target.id, { type: MSG.SET_MODE, mode: "toggle" });
});

// ---------- 消息 ----------

const handlers = {
  async [MSG.VERSION]() {
    return { ok: true, version: chrome.runtime.getManifest().version };
  },
  async [MSG.TRANSLATE](message, sender) {
    return handleTranslate(message, sender);
  },
  async [MSG.CANCEL](message, sender) {
    const ids = Array.isArray(message.requestIds) ? message.requestIds : [message.requestId];
    for (const id of ids) {
      const key = requestKey(sender, id);
      inflight.get(key)?.abort(Object.assign(new Error("翻译已取消"), { code: "CANCELLED", name: "AbortError" }));
      inflight.delete(key);
    }
    return { ok: true };
  },
  async [MSG.PAGE_STATE](message, sender) {
    if (sender.tab?.id == null || (sender.frameId ?? 0) !== 0) return { ok: true };
    tabStates.set(sender.tab.id, message.state);
    updateBadge(sender.tab.id, message.state);
    return { ok: true };
  },
  async [MSG.GET_TAB_STATE](message) {
    const tabId = message.tabId;
    const live = await sendToFrame(tabId, { type: MSG.STATE }, 0);
    if (live?.ok) return { ok: true, state: live.state, injected: true };
    return { ok: true, state: tabStates.get(tabId) || null, injected: false };
  },
  async [MSG.START](message) {
    return command(message.tabId, { type: MSG.START });
  },
  async [MSG.RESTORE](message) {
    return command(message.tabId, { type: MSG.RESTORE });
  },
  async [MSG.TOGGLE](message) {
    return command(message.tabId, { type: MSG.TOGGLE });
  },
  async [MSG.RETRY](message) {
    return command(message.tabId, { type: MSG.RETRY });
  },
  async [MSG.SET_MODE](message) {
    return command(message.tabId, { type: MSG.SET_MODE, mode: message.mode });
  },
  async [MSG.TEST_SERVICE](message) {
    const settings = await getSettings();
    const service = message.service || getService(settings, message.serviceId);
    return { ok: true, result: await testService(service, { to: settings.targetLang }) };
  },
  async [MSG.LIST_MODELS](message) {
    return { ok: true, models: await listModels(message) };
  },
  async [MSG.CLEAR_CACHE]() {
    await cache.clear();
    return { ok: true };
  },
  async [MSG.CACHE_INFO]() {
    return { ok: true, count: await cache.count().catch(() => 0) };
  },
  async [MSG.GET_USAGE]() {
    return { ok: true, usage: await getUsage() };
  },
  async [MSG.TEST_PROXY]() {
    const settings = await getSettings();
    const applied = await applyProxy(settings);
    if (!applied.ok) return { ok: false, error: { code: "PROXY_ERROR", message: applied.error } };
    if (applied.mode === "off") return { ok: false, error: { code: "PROXY_OFF", message: "代理未开启或地址为空" } };
    // 走代理真实翻译一句，验证链路
    const service = settings.services.find((item) => item.id === "google");
    try {
      const result = await testService(service, { to: settings.targetLang });
      return { ok: true, result, hosts: applied.hosts };
    } catch (error) {
      return { ok: false, error: { code: String(error.code || "PROXY_FAILED"), message: `经过代理访问失败：${error.message}` } };
    }
  },
  async [MSG.OPEN_OPTIONS](message) {
    const url = chrome.runtime.getURL(`options.html${message.hash ? `#${message.hash}` : ""}`);
    await chrome.tabs.create({ url });
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler) return false;
  handler(message, sender)
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: errorOf(error) }));
  return true;
});
