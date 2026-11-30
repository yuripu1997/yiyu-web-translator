/**
 * 段落的规范标记格式（内容脚本 ↔ 后台 ↔ 缓存共用）：
 *   普通文本做 HTML 转义（&amp; &lt; &gt;）
 *   <a i=N>…</a>   可翻译的内联元素（链接、加粗、斜体…），N 对应原节点
 *   <code i=N>…</code>  原子元素（行内代码、图片、公式、translate=no）：内容只作上下文，渲染时换回原节点
 *   <br i=N>       换行
 * Google / 微软 / 阿里云 / DeepL / Azure 都能原样保留这些标签。
 */

export function escapeText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function decodeEntities(text) {
  return String(text ?? "").replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|#39);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower === "amp") return "&";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "quot") return '"';
    if (lower === "apos" || lower === "#39") return "'";
    if (lower === "nbsp") return " ";
    const code = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
  });
}

const TAG = /<\s*(\/?)\s*([a-z][a-z0-9]*)\b([^<>]*)>/gi;

/**
 * 把（可能被引擎改动过的）标记串解析成 token：
 *   { type: "text", text } | { type: "open", id } | { type: "close" } | { type: "atom", id, text } | { type: "br" }
 * 未知标签丢弃，只保留其中的文本。
 */
export function tokenize(markup) {
  const tokens = [];
  const source = String(markup ?? "");
  let last = 0;
  let atom = null;
  const pushText = (text) => {
    if (!text) return;
    if (atom) atom.text += decodeEntities(text);
    else tokens.push({ type: "text", text: decodeEntities(text) });
  };
  for (const match of source.matchAll(TAG)) {
    pushText(source.slice(last, match.index));
    last = match.index + match[0].length;
    const [, closing, rawName, attrs] = match;
    const name = rawName.toLowerCase();
    const attrId = Number(attrs.match(/\bi\s*=\s*["']?(\d+)/)?.[1]);
    const shortId = Number(name.slice(1));
    if (atom) {
      if (closing && (name === "code" || /^x\d+$/.test(name))) atom = null;
      continue;
    }
    if (name === "code" || /^x\d+$/.test(name)) {
      const id = name === "code" ? attrId : shortId;
      if (closing || !Number.isInteger(id)) continue;
      atom = { type: "atom", id, text: "" };
      tokens.push(atom);
      if (/\/\s*$/.test(attrs)) atom = null;
    } else if (name === "a" || /^g\d+$/.test(name)) {
      const id = name === "a" ? attrId : shortId;
      if (closing) tokens.push({ type: "close" });
      else if (Number.isInteger(id)) tokens.push({ type: "open", id });
    } else if (name === "br" && !closing) {
      tokens.push({ type: "br" });
    }
  }
  pushText(source.slice(last));
  return tokens;
}

export function markupToPlain(markup) {
  return tokenize(markup).map((token) => {
    if (token.type === "text" || token.type === "atom") return token.text;
    return token.type === "br" ? "\n" : "";
  }).join("");
}

/** 规范标记 → 大模型友好的短标记：<g0>…</g0>、<x1>…</x1>，文本不转义。 */
export function toPlaceholders(markup) {
  const stack = [];
  return tokenize(markup).map((token) => {
    if (token.type === "text") return token.text;
    if (token.type === "open") {
      stack.push(token.id);
      return `<g${token.id}>`;
    }
    if (token.type === "close") return stack.length ? `</g${stack.pop()}>` : "";
    if (token.type === "atom") return `<x${token.id}>${token.text}</x${token.id}>`;
    return "<br/>";
  }).join("");
}

/** 大模型输出的短标记 → 规范标记。 */
export function fromPlaceholders(text) {
  return tokenize(text).map((token) => {
    if (token.type === "text") return escapeText(token.text);
    if (token.type === "open") return `<a i=${token.id}>`;
    if (token.type === "close") return "</a>";
    if (token.type === "atom") return `<code i=${token.id}>${escapeText(token.text)}</code>`;
    return "<br i=0>";
  }).join("");
}
