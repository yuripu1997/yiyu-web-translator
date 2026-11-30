import { getSettings, normalizeSettings, saveSettings, siteRule } from "../shared/settings.js";
import { MSG, PAGE_STATUS } from "../shared/messages.js";
import { LANGUAGES, parseInputCommand, sameLanguage } from "../shared/languages.js";
import { escapeText, markupToPlain } from "../shared/markup.js";
import { createPageSession } from "./controller.js";
import { createUi } from "./ui.js";
import { detectPageLanguage } from "./dom/lang.js";

// 同一文档只运行一次（scripting.executeScript 可能重复注入）。
// 扩展升级后旧内容脚本已与扩展断开，新版本号不同则接管。
const CONTENT_VERSION = chrome.runtime.getManifest().version;
if (globalThis.__yiyuContent !== CONTENT_VERSION) {
  globalThis.__yiyuContent = CONTENT_VERSION;
  main();
}

function main() {
  const doc = document;
  const win = window;
  const isTop = win.top === win;
  let settings = null;
  let session = null;
  let lastState = { status: PAGE_STATUS.IDLE, translated: 0, failed: 0, mode: "bilingual" };
  let notified = {};

  const send = (message) => chrome.runtime.sendMessage(message);
  const log = (...args) => settings?.debug && console.debug("[译语]", ...args);

  const ui = isTop ? createUi({
    doc,
    win,
    languages: () => LANGUAGES,
    onToggle: () => toggle(),
    onOpenOptions: () => send({ type: MSG.OPEN_OPTIONS }),
    onSetMode: (mode) => setMode(mode),
    onRetry: () => session?.retryFailed(),
    onTranslateText: translateText,
    onBallMove: (top) => saveSettings({ floatingBallTop: Math.round(top * 1000) / 1000 }),
  }) : null;

  function onState(state) {
    lastState = state;
    ui?.setPageState(state);
    if (isTop) send({ type: MSG.PAGE_STATE, state }).catch(() => {});
    report(state);
  }

  /** 只在确实需要用户知道时提示一次；成功不打扰。 */
  function report(state) {
    if (!ui || state.status === PAGE_STATUS.TRANSLATING || state.status === PAGE_STATUS.IDLE) return;
    if (state.fallback && !notified.fallback) {
      notified.fallback = true;
      ui.showToast(`当前翻译服务不可用，已自动改用${state.fallback}`, {
        action: { label: "设置", run: () => send({ type: MSG.OPEN_OPTIONS, hash: "services" }) },
      });
    }
    if (state.status === PAGE_STATUS.ERROR && !notified.error) {
      notified.error = true;
      ui.showToast(state.error?.message || "翻译失败，请检查网络或翻译服务设置", {
        duration: 0,
        action: { label: "重试", run: () => session?.retryFailed() },
      });
    }
    if (state.status === PAGE_STATUS.DONE && !state.translated && !state.failed && !notified.empty) {
      notified.empty = true;
      ui.showToast(state.sameLanguage ? "页面内容已是目标语言" : "没有找到需要翻译的内容");
    }
  }

  async function start({ manual = true } = {}) {
    if (session) return;
    // 子框架里的广告、跟踪像素等小窗口不翻译
    if (!isTop && (win.innerWidth < 320 || win.innerHeight < 160)) return;
    settings = await getSettings();
    if (session) return;
    if (!manual) {
      const lang = await detectPageLanguage(doc);
      if (lang && sameLanguage(lang, settings.targetLang)) return log("skip: page already in target language", lang);
    }
    notified = {};
    session = createPageSession({ doc, win, send, settings, onState, log });
    session.start();
  }

  function stop() {
    if (!session) return;
    session.stop();
    session = null;
    ui?.hideToast();
  }

  function toggle() {
    if (session) stop();
    else start();
  }

  function setMode(mode) {
    const next = mode === "toggle" ? (lastState.mode === "translation" ? "bilingual" : "translation") : mode;
    saveSettings({ displayMode: next });
    if (session) session.setMode(next);
    else start();
  }

  async function translateText(text, to) {
    const target = to || settings?.targetLang || "zh-CN";
    try {
      const response = await send({ type: MSG.TRANSLATE, texts: [escapeText(text)], to: target });
      const result = response?.results?.[0];
      if (!response?.ok || result?.error) return { to: target, error: result?.error || response?.error };
      return { to: target, text: markupToPlain(result.text), serviceName: response.serviceName };
    } catch (error) {
      return { to: target, error: { message: error?.message || "翻译失败" } };
    }
  }

  // ---------- 划词翻译 ----------
  let selectionTimer = 0;
  doc.addEventListener("mouseup", (event) => {
    if (!ui || !settings?.selectionTranslate || ui.owns(event) || event.button !== 0) return;
    win.clearTimeout(selectionTimer);
    selectionTimer = win.setTimeout(() => {
      const selection = win.getSelection();
      const text = selection?.toString().trim();
      if (!text || text.length > 3000 || !selection.rangeCount) return ui.hideChip();
      if (editableTarget(doc.activeElement)) return;
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      if (rect.width || rect.height) ui.showChip(rect, text);
    }, 10);
  });
  doc.addEventListener("selectionchange", () => {
    if (!win.getSelection()?.toString().trim()) ui?.hideChip();
  });

  // ---------- 悬停翻译：指针停在段落上时按下修饰键 ----------
  let pointer = { x: -1, y: -1 };
  doc.addEventListener("pointermove", (event) => {
    pointer = { x: event.clientX, y: event.clientY };
  }, { passive: true });

  function paragraphAt(x, y) {
    let el = doc.elementFromPoint(x, y);
    if (!el || el.closest("yy-ui,yy-t")) return null;
    while (el && el !== doc.body) {
      if (!win.getComputedStyle(el).display.startsWith("inline") && el.innerText?.trim()) return el;
      el = el.parentElement;
    }
    return null;
  }

  /** 元素的原文（去掉已插入的译文）。 */
  function originalText(el) {
    const clone = el.cloneNode(true);
    for (const node of clone.querySelectorAll("yy-t")) node.remove();
    return clone.textContent.replace(/\s+/g, " ").trim();
  }

  // ---------- 输入框翻译：连按三次空格 ----------
  let spaces = [];
  function editableTarget(el) {
    if (!el) return null;
    if (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|url|email|)$/i.test(el.type))) return el;
    return el.isContentEditable ? el : null;
  }

  async function translateInput(el) {
    const isField = el.tagName === "TEXTAREA" || el.tagName === "INPUT";
    const raw = (isField ? el.value : el.innerText).replace(/\s+$/, "");
    const { target, text } = parseInputCommand(raw);
    if (!text.trim()) return;
    const result = await translateText(text, target || settings.inputTarget || "en");
    if (result.error) {
      ui?.showToast(result.error.message || "输入框翻译失败");
      return;
    }
    el.focus();
    if (isField) {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
      if (setter) setter.call(el, result.text);
      else el.value = result.text;
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    } else {
      // 走 execCommand，让富文本编辑器能感知修改并支持撤销
      doc.execCommand("selectAll");
      if (!doc.execCommand("insertText", false, result.text)) el.textContent = result.text;
    }
  }

  doc.addEventListener("keydown", (event) => {
    if (!settings) return;
    if (ui && settings.hoverTranslate && event.key === settings.hoverModifier && !event.repeat && !editableTarget(doc.activeElement)) {
      const el = paragraphAt(pointer.x, pointer.y);
      const text = el && originalText(el);
      if (text && text.length < 4000) ui.showCard(el.getBoundingClientRect(), text);
      return;
    }
    const field = settings.inputTranslate && editableTarget(event.target);
    if (!field) return;
    if (event.key === " " && !event.isComposing) {
      const now = Date.now();
      spaces = spaces.filter((time) => now - time < 600);
      spaces.push(now);
      if (spaces.length >= 3) {
        spaces = [];
        event.preventDefault();
        translateInput(field);
      }
    } else {
      spaces = [];
    }
  }, true);

  // ---------- 消息 ----------
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const reply = () => sendResponse({ ok: true, state: session ? session.status() : { ...lastState, status: PAGE_STATUS.IDLE } });
    switch (message?.type) {
      case MSG.PING:
        sendResponse({ ok: true });
        return false;
      case MSG.STATE:
        reply();
        return false;
      case MSG.START:
        start().then(reply);
        return true;
      case MSG.RESTORE:
        stop();
        reply();
        return false;
      case MSG.TOGGLE:
        if (session) {
          stop();
          reply();
          return false;
        }
        start().then(reply);
        return true;
      case MSG.RETRY:
        session?.retryFailed();
        reply();
        return false;
      case MSG.SET_MODE:
        setMode(message.mode);
        reply();
        return false;
      case MSG.TRANSLATE_SELECTION: {
        const selection = win.getSelection();
        const text = message.text || selection?.toString().trim();
        if (text && ui) {
          const rect = selection?.rangeCount
            ? selection.getRangeAt(0).getBoundingClientRect()
            : { left: win.innerWidth / 2 - 200, right: win.innerWidth / 2, top: 80, bottom: 80 };
          ui.showCard(rect, text);
        }
        reply();
        return false;
      }
      case MSG.TRANSLATE_INPUT: {
        const field = editableTarget(doc.activeElement);
        if (field) translateInput(field);
        reply();
        return false;
      }
      default:
        return false;
    }
  });

  // ---------- 设置变化 ----------
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    const previous = settings;
    settings = normalizeSettings(changes.settings.newValue);
    if (ui) {
      if (settings.floatingBall) ui.showBall(settings.floatingBallTop);
      else ui.hideBall();
    }
    if (!session || !previous) return;
    if (previous.targetLang !== settings.targetLang || previous.activeService !== settings.activeService
      || previous.translateShortText !== settings.translateShortText) {
      stop();
      start();
      return;
    }
    if (previous.displayMode !== settings.displayMode) session.setMode(settings.displayMode);
    if (previous.theme !== settings.theme || previous.translationColor !== settings.translationColor) session.setTheme(settings);
  });

  // ---------- 初始化 ----------
  getSettings().then((loaded) => {
    settings = loaded;
    if (ui && settings.floatingBall) {
      if (doc.body) ui.showBall(settings.floatingBallTop);
      else doc.addEventListener("DOMContentLoaded", () => ui.showBall(settings.floatingBallTop), { once: true });
    }
    const rule = siteRule(location.hostname, settings);
    if (rule === "never") return;
    if (rule === "always" || settings.autoTranslate) start({ manual: rule === "always" });
  });
}
