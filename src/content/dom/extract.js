import { escapeText, tokenize } from "../../shared/markup.js";
import { looksLikeTarget } from "./lang.js";

/** 我们自己插入的元素。 */
export const OWN_TAGS = new Set(["YY-T", "YY-UI"]);

/** 不可见或不可翻译的元素：块级时作为边界，行内时忽略。 */
const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK", "TITLE", "BASE",
  "PRE", "TEXTAREA", "SELECT", "OPTION", "OPTGROUP", "DATALIST", "OBJECT", "EMBED",
  "IFRAME", "FRAME", "FRAMESET", "CANVAS", "VIDEO", "AUDIO", "MAP", "AREA", "PARAM",
  "SOURCE", "TRACK", "INPUT",
]);

/** 行内原子：不翻译，译文里保留一份副本（行内代码、图片、公式…）。 */
const ATOM_TAGS = new Set(["CODE", "KBD", "SAMP", "VAR", "TT", "IMG", "SVG", "MATH", "PICTURE", "OUTPUT", "METER", "PROGRESS"]);

/** display:none 时用标签名推断是否行内。 */
const INLINE_TAGS = new Set([
  "A", "ABBR", "B", "BDI", "BDO", "CITE", "CODE", "DATA", "DFN", "EM", "FONT", "I", "KBD", "MARK",
  "Q", "S", "SAMP", "SMALL", "SPAN", "STRONG", "SUB", "SUP", "TIME", "U", "VAR", "LABEL", "BIG",
  "STRIKE", "TT", "INS", "DEL", "ACRONYM", "NOBR", "IMG", "SVG", "BR", "WBR",
]);

/** 交互控件：内部文字单独成段，不和外面的句子拼在一起。 */
const BOUNDARY_TAGS = new Set(["BUTTON", "SELECT", "LABEL"]);

/** 这些容器里的短文本仍然换行显示译文（标题、段落、列表项…）。 */
const BLOCKY_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "LI", "DT", "DD", "FIGCAPTION", "CAPTION", "TD", "TH", "SUMMARY", "LEGEND"]);

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

export function plainOf(markup) {
  return tokenize(markup).filter((token) => token.type === "text").map((token) => token.text).join("").replace(/\s+/g, " ").trim();
}

/** 网址、编号、代码片段等不需要翻译的短文本。 */
export function isNoise(plain) {
  const text = plain.trim();
  const letters = (text.match(/\p{L}/gu) || []).length;
  if (!letters) return true;
  if (letters < 2 && !CJK.test(text)) return true;
  const compact = text.replace(/\s+/g, "");
  if (/^(https?:\/\/|www\.)\S+$/i.test(compact)) return true;
  if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(compact)) return true;
  if (/^[@#][\w.-]+$/.test(compact)) return true;
  if (/^[0-9a-f]{7,40}$/i.test(text) && /\d/.test(text)) return true;
  if (/^v?\d+(\.\d+)+[\w.-]*$/i.test(text)) return true;
  if (/^[\w./\\-]+\.(js|mjs|cjs|ts|tsx|jsx|css|scss|json|ya?ml|md|txt|png|jpe?g|gif|webp|svg|zip|tar|gz|pdf|py|rb|go|rs|java|c|h|cpp|sh|lock|toml|html?)$/i.test(compact)) return true;
  if (compact.length > 10) {
    const symbols = (compact.match(/[{}[\]();=<>|&*+$\\^~`]/g) || []).length;
    if (symbols / compact.length > 0.2) return true;
  }
  return false;
}

export function isShort(plain) {
  if (CJK.test(plain)) return Array.from(plain).length <= 10;
  return plain.split(/\s+/).length <= 4 && plain.length <= 32;
}

/**
 * 创建一次遍历的上下文（计算样式等缓存只在这一次遍历内有效）。
 * @param {object} options
 * @param {Document} options.doc
 * @param {string} options.exclude 额外跳过的选择器
 * @param {string} options.target 目标语言
 * @param {(node: Text) => string} options.textOf 读原文（仅译文模式会清空原文本节点）
 * @param {boolean} [options.shortText] 是否翻译菜单、按钮等短文本
 */
export function createExtractor({ doc, exclude, target, textOf = (node) => node.nodeValue, shortText = true }) {
  const view = doc.defaultView;
  const styles = new Map();
  const inlineMemo = new Map();
  const excludedMemo = new Map();

  function style(el) {
    let value = styles.get(el);
    if (!value) {
      value = view.getComputedStyle(el);
      styles.set(el, value);
    }
    return value;
  }

  function isExcluded(el) {
    let value = excludedMemo.get(el);
    if (value === undefined) {
      value = el !== doc.body && el !== doc.documentElement
        && (el.isContentEditable || el.getAttribute("translate") === "no" || (exclude ? el.matches(exclude) : false));
      excludedMemo.set(el, value);
    }
    return value;
  }

  /** "inline" | "inline-block" | "block" | "hidden" */
  function level(el) {
    // 仅译文模式下被我们隐藏的原文：按隐藏前的行内元素处理，保证重新扫描得到同一段
    if (el.hasAttribute("data-yy-hide")) return INLINE_TAGS.has(el.tagName) ? "inline" : "block";
    const display = style(el).display || (INLINE_TAGS.has(el.tagName) ? "inline" : "block");
    if (display === "none") return INLINE_TAGS.has(el.tagName) ? "hidden" : "block";
    if (display === "inline" || display === "contents" || display === "ruby") return "inline";
    if (display.startsWith("inline")) return "inline-block";
    return "block";
  }

  function isSrOnly(el) {
    const s = style(el);
    if ((s.position === "absolute" || s.position === "fixed")
      && ((s.clip && s.clip !== "auto") || /inset\(\s*50%|circle\(\s*0/.test(s.clipPath))) return true;
    const width = parseFloat(s.width);
    const height = parseFloat(s.height);
    return width <= 1 && height <= 1 && (s.overflow === "hidden" || s.overflow === "clip");
  }

  function hasText(el) {
    return /\S/.test(el.textContent || "");
  }

  /** root 本身或 body 以内的祖先被排除（不检查 html/body，站点常在上面挂各种 class）。 */
  function excludedAncestor(el) {
    for (let node = el; node && node !== doc.body && node !== doc.documentElement; node = node.parentElement) {
      if (OWN_TAGS.has(node.tagName) || isExcluded(node)) return true;
    }
    return false;
  }

  function isAtom(el) {
    return ATOM_TAGS.has(el.tagName) || isExcluded(el);
  }

  /** 元素内部是否只有行内内容（可以整体作为一段文字的一部分）。 */
  function inlineOnly(el) {
    let value = inlineMemo.get(el);
    if (value !== undefined) return value;
    value = true;
    if (!isAtom(el)) {
      for (const child of el.children) {
        if (OWN_TAGS.has(child.tagName) || SKIP_TAGS.has(child.tagName)) continue;
        const childLevel = level(child);
        if (childLevel === "hidden") continue;
        if (childLevel === "block" && hasText(child)) {
          value = false;
          break;
        }
        if (!isAtom(child) && !inlineOnly(child)) {
          value = false;
          break;
        }
      }
    }
    inlineMemo.set(el, value);
    return value;
  }

  function serializeNode(node, elements) {
    if (node.nodeType === 3) return escapeText(textOf(node));
    if (node.nodeType !== 1) return "";
    const tag = node.tagName;
    if (OWN_TAGS.has(tag)) return "";
    if (tag === "BR") return "<br i=0>";
    if (SKIP_TAGS.has(tag)) return "";
    if (level(node) === "hidden" || isSrOnly(node)) return "";
    const id = elements.push(node) - 1;
    if (isAtom(node)) return `<code i=${id}>${escapeText((node.textContent || "").replace(/\s+/g, " ").trim())}</code>`;
    let inner = "";
    for (const child of node.childNodes) inner += serializeNode(child, elements);
    return `<a i=${id}>${inner}</a>`;
  }

  function makeSegment(container, nodes, whole) {
    if (!nodes.length) return null;
    const elements = [];
    let markup = "";
    for (const node of nodes) markup += serializeNode(node, elements);
    markup = markup.replace(/\s+/g, " ").trim();
    if (!markup) return null;
    const plain = plainOf(markup);
    if (!plain || isNoise(plain) || looksLikeTarget(plain, target)) return null;
    const short = isShort(plain);
    const host = container.nodeType === 1 ? container : container.host;
    if (!host) return null;
    if (whole && (isSrOnly(host) || (host.parentElement && isSrOnly(host.parentElement)))) return null;
    if (!shortText && short && !/^H[1-6]$/.test(host.tagName)) return null;

    let display = "block";
    if (whole) {
      const s = style(host);
      const rowFlex = /flex|grid/.test(s.display) && !String(s.flexDirection).startsWith("column") && !/grid/.test(s.display);
      if (rowFlex || (short && !BLOCKY_TAGS.has(host.tagName))) display = "inline";
    } else if (short) {
      display = "inline";
    }
    return { container, nodes, whole, markup, plain, elements, display, anchor: host };
  }

  /**
   * 遍历 root，返回其中所有段落，以及遍历过的容器（用于和已有段落对比）。
   */
  function collect(root) {
    const segments = [];
    const visited = new Set();

    function visit(el) {
      visited.add(el);
      if (el.shadowRoot) visit(el.shadowRoot);
      const children = [...el.childNodes];

      // 一组全是链接/行内块的兄弟（导航、标签列表）逐个翻译，而不是拼成一句。
      let directText = false;
      let textKids = 0;
      let itemKids = 0;
      for (const child of children) {
        if (child.nodeType === 3) {
          if (/\S/.test(textOf(child))) directText = true;
        } else if (child.nodeType === 1 && !OWN_TAGS.has(child.tagName) && !SKIP_TAGS.has(child.tagName) && hasText(child)) {
          const childLevel = level(child);
          if (childLevel === "hidden") continue;
          textKids += 1;
          if (child.tagName === "A" || childLevel === "inline-block") itemKids += 1;
        }
      }
      const flow = directText || textKids <= 1 || itemKids < textKids;

      const runs = [];
      let run = [];
      let sawBlock = false;
      const flush = () => {
        if (run.length) runs.push(run);
        run = [];
      };
      for (const child of children) {
        if (child.nodeType === 3) {
          run.push(child);
          continue;
        }
        if (child.nodeType !== 1 || OWN_TAGS.has(child.tagName)) continue;
        const childLevel = level(child);
        if (SKIP_TAGS.has(child.tagName)) {
          if (childLevel === "block") {
            flush();
            sawBlock = true;
          }
          continue;
        }
        if (childLevel === "hidden") continue;
        if (BOUNDARY_TAGS.has(child.tagName) || child.getAttribute("role") === "button") {
          flush();
          if (hasText(child) && !isExcluded(child)) visit(child);
          continue;
        }
        const atom = isAtom(child);
        if (childLevel !== "block" && (flow || !hasText(child)) && (atom || inlineOnly(child))) {
          run.push(child);
          continue;
        }
        flush();
        sawBlock = true;
        // display:none 的块照常收集，等它显示出来（IntersectionObserver）时再翻译。
        if (!atom && hasText(child) && !isSrOnly(child)) visit(child);
      }
      flush();

      if (el.nodeType !== 1) {
        for (const nodes of runs) {
          const segment = makeSegment(el, nodes, false);
          if (segment) segments.push(segment);
        }
        return;
      }
      if (!sawBlock && runs.length === 1) {
        const segment = makeSegment(el, runs[0], true);
        if (segment) segments.push(segment);
        return;
      }
      for (const nodes of runs) {
        const segment = makeSegment(el, nodes, false);
        if (segment) segments.push(segment);
      }
    }

    if (root.nodeType === 1 && (SKIP_TAGS.has(root.tagName) || OWN_TAGS.has(root.tagName) || excludedAncestor(root))) {
      return { segments, visited };
    }
    visit(root);
    return { segments, visited };
  }

  return { collect, level, isExcluded, style };
}
