import { tokenize } from "../../shared/markup.js";

export const TRANSLATION_TAG = "yy-t";
export const HIDE_ATTR = "data-yy-hide";

/** 不复制到译文里的属性。 */
const DROP_ATTRS = /^(id|name|for|form|tabindex|accesskey|autofocus|contenteditable|draggable|aria-.*|data-reactid|data-testid|data-yy-.*)$/i;

function shallowClone(source) {
  const clone = source.cloneNode(false);
  for (const attr of [...clone.attributes]) {
    if (DROP_ATTRS.test(attr.name)) clone.removeAttribute(attr.name);
  }
  // 点击译文里的链接、按钮时转发给原元素，保留单页应用的路由和事件处理。
  if (source.matches?.("a[href],button,[onclick],[role='link']")) {
    clone.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
      if (!source.isConnected) return;
      event.preventDefault();
      event.stopPropagation();
      source.click();
    });
  }
  return clone;
}

function deepClone(source) {
  const clone = source.cloneNode(true);
  clone.removeAttribute?.("id");
  // 仅译文模式下原元素带着隐藏标记，副本不能继承
  clone.removeAttribute?.(HIDE_ATTR);
  for (const el of clone.querySelectorAll?.("[id]") || []) el.removeAttribute("id");
  // 原子里不应带着我们自己的译文（仅在 DOM 异常时可能发生）
  for (const el of clone.querySelectorAll?.("yy-t") || []) el.remove();
  return clone;
}

/**
 * 根据译文标记和原段落里的元素构建 DOM。只创建文本节点和原元素的副本，不解析引擎返回的 HTML。
 * @returns {DocumentFragment}
 */
export function buildTranslation(markup, elements, doc) {
  const fragment = doc.createDocumentFragment();
  const stack = [fragment];
  const used = new Set();
  for (const token of tokenize(markup)) {
    const parent = stack[stack.length - 1];
    if (token.type === "text") {
      parent.appendChild(doc.createTextNode(token.text));
    } else if (token.type === "br") {
      parent.appendChild(doc.createElement("br"));
    } else if (token.type === "open") {
      const source = elements[token.id];
      const el = source && source.nodeType === 1 && !used.has(token.id) ? shallowClone(source) : doc.createElement("span");
      used.add(token.id);
      parent.appendChild(el);
      stack.push(el);
    } else if (token.type === "close") {
      if (stack.length > 1) stack.pop();
    } else if (token.type === "atom") {
      const source = elements[token.id];
      if (source && !used.has(token.id)) {
        parent.appendChild(deepClone(source));
        used.add(token.id);
      } else if (token.text) {
        parent.appendChild(doc.createTextNode(token.text));
      }
    }
  }
  return fragment;
}

/** 段落的译文挂载点：整段容器内末尾；同一容器里的多段文字时放在最后一个节点之后。 */
function mountPoint(segment) {
  if (segment.whole) return { parent: segment.container, before: null };
  const last = segment.nodes[segment.nodes.length - 1];
  return { parent: last.parentNode, before: last.nextSibling };
}

export function createTranslationElement(segment, doc, { state, lang }) {
  const el = doc.createElement(TRANSLATION_TAG);
  el.setAttribute("data-d", segment.display);
  if (state) el.setAttribute("data-state", state);
  if (lang) el.setAttribute("lang", lang);
  el.setAttribute("translate", "no");
  const { parent, before } = mountPoint(segment);
  if (!parent?.isConnected) return null;
  parent.insertBefore(el, before);
  return el;
}

export function fillTranslation(el, segment, markup, doc) {
  el.removeAttribute("data-state");
  el.replaceChildren(buildTranslation(markup, segment.elements, doc));
}

/** 段落的原文节点（用于“仅译文”模式隐藏）。 */
export function sourceNodes(segment) {
  if (!segment.whole) return segment.nodes;
  return [...segment.container.childNodes].filter((node) => !(node.nodeType === 1 && node.tagName === "YY-T"));
}

/**
 * 仅译文模式：清空原文本节点并隐藏原元素；记录原值以便恢复。
 * originals: WeakMap<Text, string>
 */
export function hideSource(segment, originals) {
  for (const node of sourceNodes(segment)) {
    if (node.nodeType === 3) {
      if (node.nodeValue && /\S/.test(node.nodeValue)) {
        originals.set(node, node.nodeValue);
        node.nodeValue = "";
      }
    } else if (node.nodeType === 1) {
      node.setAttribute(HIDE_ATTR, "");
    }
  }
}

export function showSource(segment, originals) {
  for (const node of sourceNodes(segment)) {
    if (node.nodeType === 3) {
      if (originals.has(node) && node.nodeValue === "") node.nodeValue = originals.get(node);
      originals.delete(node);
    } else if (node.nodeType === 1) {
      node.removeAttribute(HIDE_ATTR);
    }
  }
}
