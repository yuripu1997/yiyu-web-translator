// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createExtractor, isNoise } from "../src/content/dom/extract.js";
import { buildTranslation } from "../src/content/dom/render.js";
import { excludeSelector } from "../src/content/site-rules.js";

function collect(html, { target = "zh-CN", host = "example.com", shortText = true } = {}) {
  document.body.innerHTML = html;
  const { collect } = createExtractor({ doc: document, exclude: excludeSelector(host), target, shortText });
  return collect(document.body).segments;
}

describe("段落提取", () => {
  it("段落内的链接、加粗作为内联标记，一段只请求一次", () => {
    const [segment] = collect("<p>Read the <a href='/docs'>docs</a> and <b>star</b> it.</p>");
    expect(segment.markup).toBe("Read the <a i=0>docs</a> and <a i=1>star</a> it.");
    expect(segment.whole).toBe(true);
    expect(segment.elements.map((el) => el.tagName)).toEqual(["A", "B"]);
  });

  it("行内代码是原子：不翻译，但作为上下文", () => {
    const [segment] = collect("<p>Run <code>npm install</code> first.</p>");
    expect(segment.markup).toBe("Run <code i=0>npm install</code> first.");
  });

  it("跳过 pre、script、隐藏元素、translate=no、sr-only", () => {
    const texts = collect(`
      <article>
        <h1>Getting started</h1>
        <pre><code>const value = compute();</code></pre>
        <p hidden>Hidden paragraph text</p>
        <p translate="no">Brand Name Inc</p>
        <p>Visible paragraph text here.</p>
        <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Skip to content</span>
        <script>var x = "not text";</script>
      </article>`).map((s) => s.plain);
    // display:none 的段落照常登记，等它出现在可视区时才翻译（见 controller）
    expect(texts).toEqual(expect.arrayContaining(["Getting started", "Visible paragraph text here."]));
    expect(texts).not.toContain("Brand Name Inc");
    expect(texts).not.toContain("Skip to content");
    expect(texts.some((text) => text.includes("compute") || text.includes("not text"))).toBe(false);
  });

  it("div 里的裸文本和块级子元素分开成段", () => {
    const segments = collect("<div>Intro text before list<ul><li>First item</li><li>Second item</li></ul>Outro text</div>");
    const byText = Object.fromEntries(segments.map((s) => [s.plain, s]));
    expect(Object.keys(byText).sort()).toEqual(["First item", "Intro text before list", "Outro text", "Second item"]);
    expect(byText["Intro text before list"].whole).toBe(false);
    expect(byText["First item"].whole).toBe(true);
  });

  it("导航链接逐项翻译，不拼成一句", () => {
    const segments = collect("<nav><a href='/'>Home</a> <a href='/pricing'>Pricing</a> <a href='/blog'>Blog</a></nav>");
    expect(segments.map((s) => s.plain)).toEqual(["Home", "Pricing", "Blog"]);
    expect(segments.every((s) => s.display === "inline")).toBe(true);
  });

  it("已是目标语言、纯数字、网址、文件名不翻译", () => {
    const texts = collect(`
      <p>这一段已经是中文了，不需要翻译。</p>
      <p>1,234,567</p>
      <p>https://example.com/path</p>
      <p>package.json</p>
      <p>Real English sentence.</p>`).map((s) => s.plain);
    expect(texts).toEqual(["Real English sentence."]);
  });

  it("关闭“翻译短文本”时跳过按钮式短标签，保留标题", () => {
    const texts = collect("<h2>Setup</h2><div><span>Sign in</span></div><p>Longer body text that is a sentence.</p>", { shortText: false }).map((s) => s.plain);
    expect(texts).toEqual(["Setup", "Longer body text that is a sentence."]);
  });

  it("GitHub 上跳过代码行和文件列表", () => {
    const texts = collect(`<div class="react-code-lines"><div>function main() { return 1 }</div></div><p>Project description goes here.</p>`, { host: "github.com" }).map((s) => s.plain);
    expect(texts).toEqual(["Project description goes here."]);
  });

  it("isNoise", () => {
    expect(isNoise("v1.2.3")).toBe(true);
    expect(isNoise("a3f9c2d1")).toBe(true);
    expect(isNoise("user@example.com")).toBe(true);
    expect(isNoise("OK")).toBe(false);
    expect(isNoise("设")).toBe(false);
    expect(isNoise("2.3 Reporting and Disclosure")).toBe(false);
  });
});

describe("译文构建", () => {
  it("用原元素的浅拷贝重建链接，丢弃引擎注入的任意 HTML", () => {
    document.body.innerHTML = "<p>See <a id='x' href='/docs' class='link'>docs</a> and <code>cfg</code></p>";
    const p = document.querySelector("p");
    const elements = [p.querySelector("a"), p.querySelector("code")];
    const fragment = buildTranslation('查看<a i=0>文档</a>和<code i=1>cfg</code><img src=x onerror=alert(1)><script>alert(2)</script>', elements, document);
    const box = document.createElement("div");
    box.append(fragment);
    expect(box.innerHTML).toBe('查看<a href="/docs" class="link">文档</a>和<code>cfg</code>alert(2)');
  });

  it("引擎漏掉标签或乱序时不报错", () => {
    document.body.innerHTML = "<p><b>A</b> <i>B</i></p>";
    const elements = [document.querySelector("b"), document.querySelector("i")];
    const box = document.createElement("div");
    box.append(buildTranslation("<a i=1>乙</a> <a i=0>甲</a> <a i=9>多余</a></a></a>", elements, document));
    expect(box.innerHTML).toBe("<i>乙</i> <b>甲</b> <span>多余</span>");
  });
});
