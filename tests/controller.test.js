// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPageSession } from "../src/content/controller.js";
import { MSG } from "../src/shared/messages.js";
import { normalizeSettings } from "../src/shared/settings.js";

// jsdom 没有 IntersectionObserver：除了隐藏元素都视为在可视区
function rendered(el) {
  for (let node = el; node; node = node.parentElement) {
    if (node.hidden || getComputedStyle(node).display === "none") return false;
  }
  return true;
}
class FakeIO {
  constructor(callback) {
    this.callback = callback;
  }
  observe(target) {
    queueMicrotask(() => this.callback([{ target, isIntersecting: rendered(target) }]));
  }
  unobserve() {}
  disconnect() {}
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function settle() {
  for (let i = 0; i < 8; i += 1) await tick(60);
}

const sessions = [];

function makeSession({ handler, settings = {} } = {}) {
  const states = [];
  const calls = [];
  const send = vi.fn(async (message) => {
    if (message.type !== MSG.TRANSLATE) return { ok: true };
    calls.push(message.texts);
    return handler(message.texts, calls.length);
  });
  const session = createPageSession({
    doc: document,
    win: window,
    send,
    settings: normalizeSettings({ schemaVersion: 2, ...settings }),
    onState: (state) => states.push(state),
  });
  sessions.push(session);
  return { session, states, calls, send };
}

const ok = (texts) => ({ ok: true, serviceName: "Google 翻译", results: texts.map((text) => ({ text: `【${text}】` })) });

beforeEach(() => {
  window.IntersectionObserver = FakeIO;
});
afterEach(() => {
  while (sessions.length) sessions.pop().stop();
  document.body.innerHTML = "";
});

describe("页面翻译会话", () => {
  it("翻译、显示译文、状态为 done；恢复后 DOM 与原来一致", async () => {
    document.body.innerHTML = "<article><h1>Title here</h1><p>First <a href='#'>para</a>.</p></article>";
    const before = document.body.innerHTML;
    const { session, states } = makeSession({ handler: ok });
    session.start();
    await settle();
    expect(document.querySelectorAll("yy-t").length).toBe(2);
    expect(document.querySelector("p yy-t").innerHTML).toBe('【First <a href="#">para</a>.】');
    expect(states.at(-1)).toMatchObject({ status: "done", translated: 2, failed: 0 });
    session.stop();
    sessions.length = 0;
    expect(document.body.innerHTML).toBe(before);
  });

  it("部分段落失败：只标记失败段落，可单独重试；成功段落不受影响（回归：成功却提示失败）", async () => {
    document.body.innerHTML = "<p>One paragraph.</p><p>Two paragraph.</p>";
    let round = 0;
    const { session, states } = makeSession({
      handler: (texts) => {
        round += 1;
        return { ok: true, results: texts.map((text) => (round === 1 && text.startsWith("Two") ? { error: { code: "X", message: "限流" } } : { text: `【${text}】` })) };
      },
    });
    session.start();
    await settle();
    expect(states.at(-1)).toMatchObject({ status: "done", translated: 1, failed: 1, error: null });
    expect(document.querySelector("p:nth-child(2) .yy-retry")).toBeTruthy();
    document.querySelector(".yy-retry").click();
    await settle();
    expect(states.at(-1)).toMatchObject({ status: "done", translated: 2, failed: 0 });
  });

  it("页面重渲染删掉译文后自动补回，不算失败", async () => {
    document.body.innerHTML = "<div id='app'><p>Dynamic content text.</p></div>";
    const { session, states, calls } = makeSession({ handler: ok });
    session.start();
    await settle();
    // 模拟 React 重新渲染整个列表
    document.getElementById("app").innerHTML = "<p>Dynamic content text.</p><p>New item appeared.</p>";
    await settle();
    expect([...document.querySelectorAll("yy-t")].map((el) => el.textContent)).toEqual(["【Dynamic content text.】", "【New item appeared.】"]);
    expect(states.at(-1)).toMatchObject({ status: "done", translated: 2, failed: 0 });
    expect(calls.length).toBe(2);
  });

  it("译文节点被页面删掉、原文未变：直接补回，不再请求", async () => {
    document.body.innerHTML = "<p id='k'>Keep this sentence.</p>";
    const { session, calls } = makeSession({ handler: ok });
    session.start();
    await settle();
    document.querySelector("#k yy-t").remove();
    await settle();
    expect(document.querySelector("#k yy-t").textContent).toBe("【Keep this sentence.】");
    expect(calls.length).toBe(1);
  });

  it("原文文字变化时重新翻译该段", async () => {
    document.body.innerHTML = "<p id='t'>Updated 3 minutes ago</p>";
    const { session } = makeSession({ handler: ok });
    session.start();
    await settle();
    document.querySelector("#t").firstChild.nodeValue = "Updated 4 minutes ago";
    await settle();
    expect(document.querySelector("#t yy-t").textContent).toBe("【Updated 4 minutes ago】");
    expect(document.querySelectorAll("yy-t").length).toBe(1);
  });

  it("仅译文模式隐藏原文；切回双语恢复；不会把自己的修改当成页面变化", async () => {
    document.body.innerHTML = "<p>Hello <b>world</b> text.</p>";
    const { session, calls } = makeSession({ handler: ok, settings: { displayMode: "translation" } });
    session.start();
    await settle();
    expect(document.documentElement.getAttribute("data-yy-mode")).toBe("translation");
    expect(document.querySelector("b").hasAttribute("data-yy-hide")).toBe(true);
    expect(document.querySelector("p").firstChild.nodeValue).toBe("");
    session.setMode("bilingual");
    await settle();
    expect(document.querySelector("p").firstChild.nodeValue).toBe("Hello ");
    expect(document.querySelector("b").hasAttribute("data-yy-hide")).toBe(false);
    expect(calls.length).toBe(1);
  });

  it("仅译文模式下页面重渲染后补回的译文里，行内代码仍然可见", async () => {
    document.body.innerHTML = "<p id='c'>Run <code>npm test</code> now.</p>";
    const { session } = makeSession({ handler: ok, settings: { displayMode: "translation" } });
    session.start();
    await settle();
    document.querySelector("#c yy-t").remove();
    await settle();
    const code = document.querySelector("#c yy-t code");
    expect(code.textContent).toBe("npm test");
    expect(code.hasAttribute("data-yy-hide")).toBe(false);
  });

  it("后台整体失败：状态为 error 并携带错误信息", async () => {
    document.body.innerHTML = "<p>Some text here.</p>";
    const { session, states } = makeSession({ handler: () => ({ ok: false, error: { code: "NETWORK_ERROR", message: "网络请求失败" } }) });
    session.start();
    await settle();
    expect(states.at(-1)).toMatchObject({ status: "error", failed: 1, error: { message: "网络请求失败" } });
  });

  it("引擎判定为同语言的段落静默跳过", async () => {
    document.body.innerHTML = "<p>Bonjour tout le monde.</p>";
    const { session, states } = makeSession({ handler: (texts) => ({ ok: true, results: texts.map((text) => ({ text, sameLanguage: true })) }), settings: { targetLang: "fr" } });
    session.start();
    await settle();
    expect(document.querySelectorAll("yy-t").length).toBe(0);
    expect(states.at(-1)).toMatchObject({ status: "done", translated: 0, failed: 0, sameLanguage: 1 });
  });
});
