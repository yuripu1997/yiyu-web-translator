import { engineFor } from "./engines/index.js";
import { EngineError } from "./engines/util.js";
import { Limiter, sleep } from "./limiter.js";
import { cacheKey } from "./cache.js";
import { serviceChain, SERVICE_TYPES } from "../shared/settings.js";
import { escapeText, fromPlaceholders, markupToPlain, toPlaceholders } from "../shared/markup.js";
import { sameLanguage } from "../shared/languages.js";

const MAX_ATTEMPTS = 4;
const limiters = new Map();

function limiterFor(service, engine) {
  let limiter = limiters.get(service.id);
  if (!limiter) {
    limiter = new Limiter({ concurrency: engine.concurrency, minInterval: engine.minInterval });
    limiters.set(service.id, limiter);
  }
  return limiter;
}

function namespaceOf(service) {
  const config = service.config || {};
  const route = service.type === "llm" ? [config.baseUrl, config.model, config.prompt] : [];
  return JSON.stringify([service.type, ...route]);
}

/** 规范标记 → 引擎输入；引擎输出 → 规范标记。 */
function adapter(engine) {
  if (engine.html) return { encode: (text) => text, decode: (text) => text };
  if (engine.placeholders) return { encode: toPlaceholders, decode: fromPlaceholders };
  return { encode: markupToPlain, decode: escapeText };
}

/** 超过单段上限的文本按句子切开（仅在标签之外切），翻译后拼回。 */
export function splitMarkup(text, limit) {
  if (text.length <= limit) return [text];
  const parts = [];
  let current = "";
  let depth = 0;
  const pieces = text.split(/(<[^>]*>)/);
  const flush = () => {
    if (current) parts.push(current);
    current = "";
  };
  for (const piece of pieces) {
    if (piece.startsWith("<")) {
      if (/^<a\b/i.test(piece)) depth += 1;
      else if (/^<\/a/i.test(piece)) depth = Math.max(0, depth - 1);
      current += piece;
      continue;
    }
    const sentences = piece.split(/(?<=[.!?。！？;；])\s*/);
    for (const sentence of sentences) {
      if (depth === 0 && current.length + sentence.length > limit) flush();
      if (sentence.length > limit) {
        for (let i = 0; i < sentence.length; i += limit) {
          current += sentence.slice(i, i + limit);
          if (depth === 0) flush();
        }
      } else {
        current += (current && !/\s$/.test(current) && /^\w/.test(sentence) ? " " : "") + sentence;
      }
    }
  }
  flush();
  return parts.length ? parts : [text];
}

function makeBatches(items, engine) {
  const batches = [];
  let current = [];
  let chars = 0;
  for (const item of items) {
    const size = item.input.length + (engine.itemOverhead || 0);
    if (current.length && (current.length >= engine.maxItems || chars + size > engine.maxChars)) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += size;
  }
  if (current.length) batches.push(current);
  return batches;
}

function toError(error) {
  if (error instanceof EngineError) return error;
  if (error?.name === "AbortError") return error;
  return new EngineError("ENGINE_ERROR", error?.message || "翻译失败", { retryable: true });
}

/**
 * 用一个服务翻译若干段。返回与 texts 对齐的 { value?: string, error?: EngineError, detected?: string }。
 * 批次内失败的段落自动退避重试；整个引擎不可用（fatal）时抛出，由上层切换到下一个服务。
 */
async function translateWithService(texts, service, { from, to, signal, fetch, onUsage }) {
  const engine = engineFor(service.type);
  const { encode, decode } = adapter(engine);
  const limiter = limiterFor(service, engine);
  const results = texts.map(() => null);

  // 拆出子段
  const units = [];
  texts.forEach((text, index) => {
    const pieces = splitMarkup(text, engine.maxItemChars);
    pieces.forEach((piece, part) => units.push({ index, part, input: encode(piece), parts: pieces.length }));
  });
  const outputs = texts.map(() => []);
  const detected = texts.map(() => "");
  const failures = texts.map(() => null);

  let pending = units;
  let limits = engine;
  const splitNext = new Set();
  for (let attempt = 0; attempt < MAX_ATTEMPTS && pending.length; attempt += 1) {
    if (attempt > 0 && !splitNext.size) await sleep(500 * 2 ** (attempt - 1) + Math.random() * 250, signal);
    if (splitNext.size) {
      const largest = Math.max(...splitNext);
      limits = { ...limits, maxItems: Math.max(1, Math.floor(largest / 2)), maxChars: Math.floor(limits.maxChars / 2) };
      splitNext.clear();
    }
    const retry = [];
    let fatal = null;
    await Promise.all(makeBatches(pending, limits).map(async (batch) => {
      try {
        const response = await limiter.run(
          () => engine.translate(batch.map((unit) => unit.input), { from, to, fetch, config: service.config || {}, signal }),
          signal,
        );
        if (response.usage) onUsage?.(response.usage);
        batch.forEach((unit, i) => {
          const error = response.errors?.[i];
          const value = response.translations?.[i];
          if (error || typeof value !== "string") {
            const failure = toError(error || new EngineError("EMPTY", "没有返回译文", { retryable: true }));
            failures[unit.index] = failure;
            if (failure.retryable) retry.push(unit);
            return;
          }
          outputs[unit.index][unit.part] = decode(value);
          if (response.detected?.[i]) detected[unit.index] ||= response.detected[i];
        });
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        const failure = toError(error);
        // 请求整体过长：拆成两半重新排队，而不是判失败
        if (failure.code.endsWith("TOO_LONG") && batch.length > 1) {
          retry.push(...batch);
          splitNext.add(batch.length);
          return;
        }
        if (failure.status === 429 || /Throttl|RequestLimit/i.test(failure.code)) limiter.slowDown(2000 * (attempt + 1));
        if (failure.fatal) fatal ||= failure;
        for (const unit of batch) {
          failures[unit.index] = failure;
          if (failure.retryable) retry.push(unit);
        }
      }
    }));
    if (fatal) throw fatal;
    // 已经成功的段落不再重试（一段的多个子段里只要有一个失败就整段重试那一个子段）
    pending = retry.filter((unit) => outputs[unit.index][unit.part] === undefined);
  }

  texts.forEach((text, index) => {
    const parts = outputs[index];
    const complete = parts.length && units.filter((unit) => unit.index === index).every((unit) => typeof parts[unit.part] === "string");
    if (complete) {
      results[index] = { value: parts.join(""), detected: detected[index] };
    } else {
      results[index] = { error: failures[index] || new EngineError("EMPTY", "没有返回译文") };
    }
  });
  return results;
}

function formatError(error) {
  return { code: String(error?.code || "ERROR"), message: String(error?.message || "翻译失败") };
}

/**
 * 翻译入口。texts 为规范标记串。
 * @returns {Promise<{ results: Array<{text?: string, error?: {code,message}, sameLanguage?: boolean}>, service: string, fallback: string|null, failedServices: Array }>}
 */
export async function translate(texts, settings, { from = settings.sourceLang, to = settings.targetLang, serviceId, signal, fetch = globalThis.fetch.bind(globalThis), cache, onUsage } = {}) {
  const results = texts.map(() => null);
  const unique = new Map();
  texts.forEach((text, index) => {
    const key = String(text ?? "");
    if (!key.trim()) {
      results[index] = { text: "" };
      return;
    }
    if (!unique.has(key)) unique.set(key, []);
    unique.get(key).push(index);
  });

  const chain = serviceChain(settings, serviceId);
  const failedServices = [];
  let remaining = [...unique.keys()];
  let usedService = null;
  let lastErrors = new Map();

  const assign = (text, result) => {
    for (const index of unique.get(text)) results[index] = result;
  };

  for (const service of chain) {
    if (!remaining.length) break;
    signal?.throwIfAborted();
    const namespace = namespaceOf(service);
    const useCache = settings.cache !== false && cache;

    let todo = remaining;
    if (useCache) {
      try {
        const keys = remaining.map((text) => cacheKey(namespace, from, to, text));
        const hits = await cache.getMany(keys);
        todo = [];
        remaining.forEach((text, i) => {
          if (typeof hits[i] === "string") assign(text, { text: hits[i], cached: true });
          else todo.push(text);
        });
        if (todo.length < remaining.length) usedService ||= service.id;
      } catch {
        todo = remaining;
      }
    }
    if (!todo.length) {
      remaining = [];
      break;
    }

    let outcome;
    try {
      outcome = await translateWithService(todo, service, { from, to, signal, fetch, onUsage });
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      failedServices.push({ id: service.id, name: service.name, ...formatError(error) });
      for (const text of todo) lastErrors.set(text, error);
      remaining = todo;
      continue;
    }

    const entries = [];
    const next = [];
    todo.forEach((text, i) => {
      const result = outcome[i];
      if (result.value !== undefined) {
        const same = Boolean(result.detected) && sameLanguage(result.detected, to);
        assign(text, { text: result.value, ...(same ? { sameLanguage: true } : {}) });
        entries.push([cacheKey(namespace, from, to, text), result.value]);
      } else {
        lastErrors.set(text, result.error);
        next.push(text);
      }
    });
    if (entries.length) {
      usedService ||= service.id;
      if (useCache) cache.setMany(entries).catch(() => {});
    }
    if (next.length && next.length === todo.length) {
      failedServices.push({ id: service.id, name: service.name, ...formatError(lastErrors.get(next[0])) });
    }
    remaining = next;
  }

  for (const text of remaining) assign(text, { error: formatError(lastErrors.get(text)) });

  const primary = chain[0];
  const used = usedService || primary.id;
  return {
    results,
    service: used,
    serviceName: chain.find((service) => service.id === used)?.name || "",
    fallback: used !== primary.id ? used : null,
    failedServices,
  };
}

/** 设置页「测试」按钮：直接调用一次，不走缓存和回退。 */
export async function testService(service, { to = "zh-CN", fetch = globalThis.fetch.bind(globalThis) } = {}) {
  const engine = engineFor(service.type);
  const started = Date.now();
  const response = await engine.translate([adapter(engine).encode("Hello, world! This is a translation test.")], {
    from: "en", to, fetch, config: service.config || {},
  });
  if (response.errors?.[0]) throw response.errors[0];
  return { text: markupToPlain(adapter(engine).decode(response.translations[0])), ms: Date.now() - started };
}

export function isFreeService(service) {
  return Boolean(SERVICE_TYPES[service?.type]?.free);
}

