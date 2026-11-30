import { describe, expect, it, vi } from "vitest";
import { translate, splitMarkup } from "../src/background/translator.js";
import { createCache } from "../src/background/cache.js";
import { DEFAULT_SETTINGS, normalizeSettings } from "../src/shared/settings.js";
import { resetMicrosoftSession } from "../src/background/engines/microsoft.js";

function googleResponse(texts, map = (t) => `译:${t}`, detected = "en") {
  return new Response(JSON.stringify([texts.map(map), texts.map(() => detected)]), { status: 200 });
}

function googleFetch(handler) {
  return vi.fn(async (url, init) => {
    if (!String(url).includes("translateHtml")) throw new Error(`unexpected ${url}`);
    const [[texts]] = JSON.parse(init.body);
    return handler(texts);
  });
}

const settings = normalizeSettings({ ...DEFAULT_SETTINGS, fallback: false });

describe("translate()", () => {
  it("去重、保持顺序、空串直接返回", async () => {
    const fetch = googleFetch((texts) => googleResponse(texts));
    const { results, service } = await translate(["a", "", "b", "a"], settings, { fetch });
    expect(results.map((r) => r.text)).toEqual(["译:a", "", "译:b", "译:a"]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body)[0][0]).toEqual(["a", "b"]);
    expect(service).toBe("google");
  });

  it("限流后退避重试，最终全部成功（回归：限流导致“保留原文”）", async () => {
    let calls = 0;
    const fetch = googleFetch((texts) => (++calls === 1 ? new Response("busy", { status: 429 }) : googleResponse(texts)));
    const { results } = await translate(["x", "y"], settings, { fetch });
    expect(results.every((r) => r.text?.startsWith("译:"))).toBe(true);
    expect(calls).toBe(2);
  });

  it("命中缓存时不再请求", async () => {
    const cache = createCache({ indexedDB: null });
    const fetch = googleFetch((texts) => googleResponse(texts));
    await translate(["hello"], settings, { fetch, cache });
    const second = await translate(["hello"], settings, { fetch, cache });
    expect(second.results[0]).toMatchObject({ text: "译:hello", cached: true });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("主引擎不可用时切换到下一个，并报告 fallback", async () => {
    resetMicrosoftSession();
    const withFallback = normalizeSettings({ ...DEFAULT_SETTINGS });
    const fetch = vi.fn(async (url, init) => {
      if (String(url).includes("translateHtml")) return new Response("forbidden", { status: 403 });
      if (String(url).startsWith("https://www.bing.com/translator")) {
        return new Response('IG:"ABC" data-iid="translator.5028" params_AbusePreventionHelper = [123,"tok",3600000]');
      }
      const text = new URLSearchParams(init.body).get("text");
      return new Response(JSON.stringify([{ translations: [{ text: text.replace(/>([^<]+)</g, ">微软:$1<") }], detectedLanguage: { language: "en" } }]));
    });
    const result = await translate(["one", "two"], withFallback, { fetch });
    expect(result.results.map((r) => r.text)).toEqual(["微软:one", "微软:two"]);
    expect(result.fallback).toBe("microsoft");
    expect(result.failedServices[0]).toMatchObject({ id: "google" });
  });

  it("引擎检测到的源语言与目标相同时标记 sameLanguage", async () => {
    const fetch = googleFetch((texts) => googleResponse(texts, (t) => t, "zh-CN"));
    const { results } = await translate(["你好"], settings, { fetch });
    expect(results[0]).toMatchObject({ text: "你好", sameLanguage: true });
  });

  it("纯文本引擎收到标记时降级为纯文本并转义", async () => {
    const llm = normalizeSettings({
      ...DEFAULT_SETTINGS,
      fallback: false,
      activeService: "my-llm",
      services: [{ id: "my-llm", type: "llm", config: { baseUrl: "http://127.0.0.1:1/v1", model: "m" } }],
    });
    const fetch = vi.fn(async (_url, init) => {
      const input = JSON.parse(JSON.parse(init.body).messages[1].content);
      expect(input["0"]).toBe("Read <g0>the docs</g0> & <x1>npm</x1>");
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ 0: "阅读<g0>文档</g0>和<x1>npm</x1>" }) } }] }));
    });
    const { results } = await translate(['Read <a i=0>the docs</a> &amp; <code i=1>npm</code>'], llm, { fetch });
    expect(results[0].text).toBe("阅读<a i=0>文档</a>和<code i=1>npm</code>");
  });

  it("取消时抛出 AbortError，不返回半成品", async () => {
    const controller = new AbortController();
    const fetch = googleFetch(async () => {
      controller.abort(Object.assign(new Error("cancel"), { name: "AbortError" }));
      return new Response("", { status: 500 });
    });
    await expect(translate(["z"], settings, { fetch, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("splitMarkup", () => {
  it("超长段按句子切分，不在链接内部切", () => {
    const text = `${"Sentence one. ".repeat(10)}<a i=0>${"link text ".repeat(5)}</a> ${"Tail. ".repeat(10)}`;
    const parts = splitMarkup(text, 80);
    expect(parts.join("").replace(/\s+/g, "")).toBe(text.replace(/\s+/g, ""));
    for (const part of parts) {
      expect((part.match(/<a /g) || []).length).toBe((part.match(/<\/a>/g) || []).length);
    }
  });
});
