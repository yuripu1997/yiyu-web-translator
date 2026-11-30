import { MSG, PAGE_STATUS } from "../shared/messages.js";
import { createExtractor, OWN_TAGS } from "./dom/extract.js";
import { createTranslationElement, fillTranslation, hideSource, HIDE_ATTR, showSource, sourceNodes, TRANSLATION_TAG } from "./dom/render.js";
import { injectPageStyle } from "./styles.js";
import { excludeSelector } from "./site-rules.js";

const BATCH_CHARS = 2400;
const BATCH_ITEMS = 24;
const FLUSH_DELAY = 40;
const MUTATION_DELAY = 300;

/**
 * 一次页面翻译会话。状态只来自段落：pending → loading → done | error | skipped。
 * 页面重渲染导致译文节点消失、原文改变时，视为新的段落重新排队（命中缓存后立即补回），不计为失败。
 */
export function createPageSession({ doc, win, send, settings, onState, log = () => {} }) {
  const exclude = excludeSelector(win.location.hostname);
  const target = settings.targetLang;
  const originals = new WeakMap();
  const segments = new Set();
  const byElement = new Map();
  const roots = new Set([doc]);
  const anchorMap = new Map();
  const queue = [];
  const inflight = new Map();
  let requestCounter = 0;
  let mode = settings.displayMode;
  let stopped = false;
  let flushTimer = 0;
  let mutationTimer = 0;
  let stateTimer = 0;
  const dirty = new Set();
  const counts = { done: 0, error: 0, sameLanguage: 0 };
  let lastError = null;
  let fallbackName = "";
  let serviceName = "";

  const io = new win.IntersectionObserver(onIntersect, { rootMargin: "600px 0px 900px 0px" });
  const mo = new win.MutationObserver(onMutations);

  const extractor = () => createExtractor({
    doc,
    exclude,
    target,
    shortText: settings.translateShortText !== false,
    textOf: (node) => (originals.has(node) && node.nodeValue === "" ? originals.get(node) : node.nodeValue),
  });

  // ---------- 状态 ----------

  function status() {
    let loading = 0;
    let pending = 0;
    for (const segment of segments) {
      if (segment.state === "loading") loading += 1;
      else if (segment.state === "pending" && segment.visible) pending += 1;
    }
    const busy = loading + pending > 0;
    return {
      status: stopped ? PAGE_STATUS.IDLE : busy ? PAGE_STATUS.TRANSLATING : counts.done || !counts.error ? PAGE_STATUS.DONE : PAGE_STATUS.ERROR,
      translated: counts.done,
      failed: counts.error,
      sameLanguage: counts.sameLanguage,
      pending: loading + pending,
      mode,
      service: serviceName,
      fallback: fallbackName,
      error: counts.error && !counts.done ? lastError : null,
    };
  }

  function emitState() {
    if (stateTimer) return;
    stateTimer = win.setTimeout(() => {
      stateTimer = 0;
      onState(status());
    }, 120);
  }

  // ---------- 收集 ----------

  function segmentKey(segment) {
    return segment.whole ? segment.container : segment.nodes[0];
  }

  function register(found) {
    const key = segmentKey(found);
    const existing = byElement.get(key);
    if (existing && existing.markup === found.markup && existing.nodes.length === found.nodes.length
      && existing.nodes.every((node, i) => node === found.nodes[i])) {
      return existing;
    }
    if (existing) drop(existing);
    const segment = { ...found, state: "pending", visible: false, el: null, result: null };
    segments.add(segment);
    byElement.set(key, segment);
    io.observe(segment.anchor);
    const list = anchorMap.get(segment.anchor) || [];
    list.push(segment);
    anchorMap.set(segment.anchor, list);
    return segment;
  }

  function drop(segment) {
    segments.delete(segment);
    if (byElement.get(segmentKey(segment)) === segment) byElement.delete(segmentKey(segment));
    const list = anchorMap.get(segment.anchor);
    if (list) {
      const next = list.filter((item) => item !== segment);
      if (next.length) anchorMap.set(segment.anchor, next);
      else {
        anchorMap.delete(segment.anchor);
        io.unobserve(segment.anchor);
      }
    }
    if (segment.state === "done") counts.done -= 1;
    if (segment.state === "error") counts.error -= 1;
    if (segment.state === "skipped" && segment.sameLanguage) counts.sameLanguage -= 1;
    showSource(segment, originals);
    segment.el?.remove();
    segment.state = "dropped";
  }

  function scan(root) {
    const { segments: found } = extractor().collect(root);
    const registered = [];
    for (const item of found) {
      if (item.anchor.closest?.(TRANSLATION_TAG)) continue;
      registered.push(register(item));
    }
    // 开放的 Shadow DOM
    const walker = doc.createTreeWalker(root.nodeType === 9 ? root.body || root.documentElement : root, win.NodeFilter.SHOW_ELEMENT);
    for (let el = walker.currentNode; el; el = walker.nextNode()) {
      if (el.shadowRoot && !roots.has(el.shadowRoot)) {
        roots.add(el.shadowRoot);
        injectPageStyle(el.shadowRoot);
        mo.observe(el.shadowRoot, { childList: true, subtree: true, characterData: true });
      }
    }
    return registered;
  }

  // ---------- 可见区优先 ----------

  function onIntersect(entries) {
    for (const entry of entries) {
      for (const segment of anchorMap.get(entry.target) || []) {
        segment.visible = entry.isIntersecting || segment.visible;
        if (entry.isIntersecting && segment.state === "pending") enqueue(segment);
      }
    }
    emitState();
  }

  function enqueue(segment) {
    if (segment.queued) return;
    segment.queued = true;
    queue.push(segment);
    if (!flushTimer) flushTimer = win.setTimeout(flush, FLUSH_DELAY);
  }

  function flush() {
    flushTimer = 0;
    if (stopped) return;
    const ready = queue.splice(0).filter((segment) => segments.has(segment) && segment.state === "pending");
    // 文档顺序：从上到下
    ready.sort((a, b) => (a.anchor === b.anchor ? 0 : a.anchor.compareDocumentPosition(b.anchor) & 4 ? -1 : 1));
    let batch = [];
    let chars = 0;
    for (const segment of ready) {
      segment.queued = false;
      if (batch.length && (batch.length >= BATCH_ITEMS || chars + segment.markup.length > BATCH_CHARS)) {
        request(batch);
        batch = [];
        chars = 0;
      }
      batch.push(segment);
      chars += segment.markup.length;
    }
    if (batch.length) request(batch);
  }

  function markLoading(segment) {
    segment.state = "loading";
    if (!segment.el?.isConnected) segment.el = createTranslationElement(segment, doc, { state: "loading", lang: target });
    else segment.el.setAttribute("data-state", "loading");
    if (segment.el && segment.display === "block" && segment.whole) segment.el.setAttribute("data-d", "block");
  }

  async function request(batch) {
    const requestId = `${Date.now().toString(36)}-${++requestCounter}`;
    for (const segment of batch) markLoading(segment);
    inflight.set(requestId, batch);
    emitState();
    let response;
    try {
      response = await send({ type: MSG.TRANSLATE, requestId, texts: batch.map((segment) => segment.markup) });
    } catch (error) {
      response = { ok: false, error: { code: "EXTENSION_ERROR", message: error?.message || "扩展连接中断，请刷新页面" } };
    }
    inflight.delete(requestId);
    if (stopped) return;
    if (response?.fallback && !fallbackName) fallbackName = response.serviceName || response.fallback;
    if (response?.serviceName) serviceName = response.serviceName;
    batch.forEach((segment, index) => {
      if (!segments.has(segment)) return;
      const result = response?.ok ? response.results?.[index] : { error: response?.error };
      apply(segment, result || { error: { code: "EMPTY", message: "没有返回译文" } });
    });
    emitState();
  }

  function apply(segment, result) {
    mo.takeRecords();
    if (result.text !== undefined && result.text !== null && !result.error) {
      const plain = result.text.replace(/<[^>]*>/g, "").trim();
      if (!plain || result.sameLanguage || plain === segment.plain) {
        segment.state = "skipped";
        segment.sameLanguage = Boolean(result.sameLanguage);
        if (segment.sameLanguage) counts.sameLanguage += 1;
        segment.el?.remove();
        segment.el = null;
      } else {
        if (!segment.el?.isConnected) segment.el = createTranslationElement(segment, doc, { lang: target });
        if (!segment.el) return;
        fillTranslation(segment.el, segment, result.text, doc);
        segment.result = result.text;
        segment.state = "done";
        counts.done += 1;
        if (mode === "translation") hideSource(segment, originals);
      }
    } else {
      segment.state = "error";
      counts.error += 1;
      lastError = result.error || lastError;
      if (!segment.el?.isConnected) segment.el = createTranslationElement(segment, doc, { lang: target });
      if (segment.el) renderError(segment);
    }
    mo.takeRecords();
  }

  function renderError(segment) {
    const el = segment.el;
    el.setAttribute("data-state", "error");
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "yy-retry";
    button.title = segment.error?.message || lastError?.message || "翻译失败";
    button.textContent = "↻ 重试";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      retrySegment(segment);
    });
    el.replaceChildren(button);
  }

  function retrySegment(segment) {
    if (segment.state !== "error") return;
    counts.error -= 1;
    segment.state = "pending";
    enqueue(segment);
    emitState();
  }

  // ---------- 页面变化 ----------

  function isOwn(node) {
    const el = node.nodeType === 1 ? node : node.parentElement;
    return Boolean(el && (OWN_TAGS.has(el.tagName) || el.closest(TRANSLATION_TAG) || el.closest("[data-yy-ui]")));
  }

  function onMutations(records) {
    for (const record of records) {
      if (record.type === "characterData") {
        if (isOwn(record.target)) continue;
        // 仅译文模式下我们自己清空的文本节点
        if (record.target.nodeValue === "" && originals.has(record.target)) continue;
        dirty.add(record.target.parentElement);
        continue;
      }
      if (isOwn(record.target)) continue;
      const added = [...record.addedNodes].filter((node) => !isOwn(node) && !(node.nodeType === 1 && node.tagName === "YY-T"));
      const removed = [...record.removedNodes].filter((node) => !(node.nodeType === 1 && node.tagName === "YY-T"));
      const ownRemoved = [...record.removedNodes].some((node) => node.nodeType === 1 && node.tagName === "YY-T");
      if (added.length || removed.length || ownRemoved) dirty.add(record.target);
    }
    if (dirty.size && !mutationTimer) mutationTimer = win.setTimeout(processDirty, MUTATION_DELAY);
  }

  function processDirty() {
    mutationTimer = 0;
    if (stopped) return;
    const targets = [...dirty].filter((el) => el?.isConnected);
    dirty.clear();
    // 只保留最外层
    const tops = targets.filter((el) => !targets.some((other) => other !== el && other.contains(el)));

    // 1. 已有段落：原文变了 / 被移出文档 / 译文被页面删掉
    for (const segment of [...segments]) {
      const gone = segment.whole ? !segment.container.isConnected : !segment.nodes.every((node) => node.isConnected);
      if (gone) {
        drop(segment);
        continue;
      }
      // 页面删掉了我们的译文节点（重渲染）：原文没变就直接用已有译文补回，不再请求
      if (segment.state === "done" && !segment.el?.isConnected) {
        segment.el = createTranslationElement(segment, doc, { lang: target });
        if (segment.el) fillTranslation(segment.el, segment, segment.result, doc);
      }
    }
    // 2. 重新扫描变动的区域：新内容入队；文本变化的段落被替换
    for (const el of tops) {
      if (el.nodeType === 1 && (el.closest(TRANSLATION_TAG) || el.closest("[data-yy-ui]"))) continue;
      scanChanged(el);
    }
    emitState();
  }

  function scanChanged(el) {
    // 向上找到最近的已登记容器，从那里重扫，避免把半个段落当成新段落
    let root = el.nodeType === 1 ? el : el.parentNode;
    for (let node = root; node && node !== doc.body; node = node.parentElement) {
      if (byElement.has(node) && byElement.get(node).whole) {
        root = node.parentElement || node;
        break;
      }
    }
    const before = [...segments].filter((segment) => root.contains(segment.anchor));
    const current = new Set(scan(root));
    // 原段落仍在文档里但不再被识别（结构变了）→ 删除
    for (const segment of before) {
      if (segments.has(segment) && !current.has(segment)) drop(segment);
    }
    // 仅译文模式：页面把原文写回来时重新隐藏
    if (mode === "translation") {
      for (const segment of current) if (segment.state === "done") hideSource(segment, originals);
    }
  }

  // ---------- 对外 ----------

  function start() {
    injectPageStyle(doc);
    applyMode(mode);
    applyTheme(settings);
    scan(doc.body);
    mo.observe(doc.body, { childList: true, subtree: true, characterData: true });
    log("session start", segments.size, "segments");
    emitState();
  }

  function applyMode(next) {
    mode = next === "translation" ? "translation" : "bilingual";
    doc.documentElement.setAttribute("data-yy-mode", mode);
    mo.takeRecords();
    for (const segment of segments) {
      if (segment.state !== "done") continue;
      if (mode === "translation") hideSource(segment, originals);
      else showSource(segment, originals);
    }
    mo.takeRecords();
    emitState();
  }

  function applyTheme(next) {
    doc.documentElement.setAttribute("data-yy-theme", next.theme || "none");
    if (next.translationColor) doc.documentElement.style.setProperty("--yy-color", next.translationColor);
    else doc.documentElement.style.removeProperty("--yy-color");
  }

  function retryFailed() {
    for (const segment of segments) if (segment.state === "error") retrySegment(segment);
  }

  function stop() {
    stopped = true;
    io.disconnect();
    mo.disconnect();
    win.clearTimeout(flushTimer);
    win.clearTimeout(mutationTimer);
    win.clearTimeout(stateTimer);
    if (inflight.size) send({ type: MSG.CANCEL, requestIds: [...inflight.keys()] }).catch(() => {});
    inflight.clear();
    for (const segment of segments) {
      showSource(segment, originals);
      segment.el?.remove();
    }
    segments.clear();
    byElement.clear();
    anchorMap.clear();
    for (const root of roots) {
      for (const el of root.querySelectorAll?.(`${TRANSLATION_TAG}`) || []) el.remove();
      for (const el of root.querySelectorAll?.(`[${HIDE_ATTR}]`) || []) el.removeAttribute(HIDE_ATTR);
    }
    doc.documentElement.removeAttribute("data-yy-mode");
    doc.documentElement.removeAttribute("data-yy-theme");
    doc.documentElement.style.removeProperty("--yy-color");
    onState(status());
  }

  return {
    start,
    stop,
    setMode: applyMode,
    setTheme: applyTheme,
    retryFailed,
    status,
    get mode() {
      return mode;
    },
    // 测试用
    _segments: segments,
    _sourceNodes: sourceNodes,
  };
}
