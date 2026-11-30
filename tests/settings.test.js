import { describe, expect, it } from "vitest";
import { isDomainMatch, migrateLegacy, normalizeSettings, serviceChain, siteRule, withSiteRule } from "../src/shared/settings.js";
import { fromPlaceholders, markupToPlain, toPlaceholders, tokenize } from "../src/shared/markup.js";
import { normalizeLanguage, parseInputCommand } from "../src/shared/languages.js";

describe("设置迁移（译屿 0.1.x → v2）", () => {
  it("保留阿里云/大模型连接，丢弃 MyMemory，语言代码归一", () => {
    const settings = normalizeSettings({
      provider: "alibaba",
      activeProfileId: "p2",
      targetLang: "jp",
      autoFallback: true,
      neverTranslateDomains: "a.com\n*.b.com",
      profiles: [
        { id: "p1", provider: "mymemory", name: "MyMemory · 默认", config: {} },
        { id: "p2", provider: "alibaba", name: "阿里云 · 默认", config: { alibabaAccessKeyId: "id", alibabaAccessKeySecret: "sec" } },
        { id: "p3", provider: "llm", name: "DeepSeek", config: { llmBaseUrl: "https://api.deepseek.com", llmApiKey: "k", llmModel: "deepseek-chat" } },
      ],
    });
    expect(settings.schemaVersion).toBe(2);
    expect(settings.targetLang).toBe("ja");
    expect(settings.activeService).toBe("p2");
    expect(settings.services.map((s) => s.id)).toEqual(["google", "microsoft", "p2", "p3"]);
    expect(settings.services.find((s) => s.id === "p2")).toMatchObject({ name: "阿里云", config: { accessKeyId: "id", accessKeySecret: "sec" } });
    expect(settings.neverTranslate).toEqual(["a.com", "*.b.com"]);
  });

  it("没有任何旧配置时默认使用 Google 免费引擎", () => {
    expect(normalizeSettings(undefined).activeService).toBe("google");
    expect(migrateLegacy({ provider: "mymemory" }).activeService).toBe("google");
  });

  it("回退链：当前 → 已配置的付费服务 → 免费引擎；未配置的跳过", () => {
    const settings = normalizeSettings({
      schemaVersion: 2,
      activeService: "ali",
      services: [
        { id: "ali", type: "alibaba", config: { accessKeyId: "a", accessKeySecret: "b" } },
        { id: "deepl", type: "deepl", config: { apiKey: "" } },
      ],
    });
    expect(serviceChain(settings).map((s) => s.id)).toEqual(["ali", "google", "microsoft"]);
    expect(serviceChain({ ...settings, fallback: false }).map((s) => s.id)).toEqual(["ali"]);
  });
});

describe("站点规则", () => {
  it("匹配子域名，切换规则时去掉旧条目", () => {
    expect(isDomainMatch("docs.github.com", ["github.com"])).toBe(true);
    expect(isDomainMatch("notgithub.com", ["github.com"])).toBe(false);
    const settings = normalizeSettings({ schemaVersion: 2, alwaysTranslate: ["example.com"] });
    expect(siteRule("example.com", settings)).toBe("always");
    const patch = withSiteRule(settings, "example.com", "never");
    expect(patch).toEqual({ alwaysTranslate: [], neverTranslate: ["example.com"] });
  });
});

describe("标记格式", () => {
  it("占位符往返", () => {
    const markup = 'Use <a i=0>npm <a i=1>install</a></a> &amp; <code i=2>a&lt;b</code> now';
    expect(toPlaceholders(markup)).toBe("Use <g0>npm <g1>install</g1></g0> & <x2>a<b</x2> now");
    expect(fromPlaceholders("用<g0>npm <g1>安装</g1></g0>和<x2>a<b</x2>，<x3/>")).toBe("用<a i=0>npm <a i=1>安装</a></a>和<code i=2>a&lt;b</code>，<code i=3></code>");
    expect(markupToPlain(markup)).toBe("Use npm install & a<b now");
  });

  it("未知标签和事件属性一律丢弃", () => {
    const tokens = tokenize('<img src=x onerror=alert(1)><script>evil()</script>好<a i=0 href="javascript:x">链接</a>');
    expect(tokens).toEqual([
      { type: "text", text: "evil()" },
      { type: "text", text: "好" },
      { type: "open", id: 0 },
      { type: "text", text: "链接" },
      { type: "close" },
    ]);
  });
});

describe("语言", () => {
  it("归一化与输入框命令", () => {
    expect(normalizeLanguage("zh-Hant-HK")).toBe("zh-TW");
    expect(normalizeLanguage("en-US")).toBe("en");
    expect(normalizeLanguage("auto")).toBe("");
    expect(parseInputCommand("/ja 你好")).toEqual({ target: "ja", text: "你好" });
    expect(parseInputCommand("/unknown 你好")).toEqual({ target: null, text: "/unknown 你好" });
  });
});
