import { languageEnglishName } from "../../shared/languages.js";
import { EngineError, isAuthStatus, isRetryableStatus, requestJson } from "./util.js";

export function chatCompletionsUrl(baseUrl) {
  const base = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) throw new EngineError("MISSING_BASE_URL", "请填写以 http(s):// 开头的接口地址", { fatal: true });
  return /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
}

const DEFAULT_PROMPT = [
  "You are a professional translator for web pages. Translate each segment into {{to}}.",
  "Input is a JSON object mapping ids to segments; reply with ONLY a JSON object mapping the same ids to translations.",
  "Segments may contain inline tags like <a0>…</a0> or <b1/>: keep every tag exactly, moving it to the matching words.",
  "Keep code, URLs, product names and numbers unchanged. If a segment is already in {{to}}, return it unchanged.",
  "No explanations, no markdown fences.",
].join("\n");

function stripFence(text) {
  return String(text || "").replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
}

/** 解析模型输出：优先对象 {id: text}，兼容数组。返回与 count 对齐、缺失为 null 的数组。 */
export function parseTranslations(content, count) {
  const cleaned = stripFence(content);
  const start = cleaned.search(/[[{]/);
  if (start === -1) return Array(count).fill(null);
  const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
  let parsed;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return Array(count).fill(null);
  }
  const pick = (value) => {
    if (typeof value === "string") return value;
    if (value && typeof value === "object") return String(value.translation ?? value.text ?? "") || null;
    return null;
  };
  if (Array.isArray(parsed)) {
    return Array.from({ length: count }, (_, index) => (parsed.length === count ? pick(parsed[index]) : null));
  }
  const source = parsed?.translations && typeof parsed.translations === "object" ? parsed.translations : parsed;
  return Array.from({ length: count }, (_, index) => pick(source?.[String(index)]));
}

function messageContent(body) {
  const message = body?.choices?.[0]?.message;
  if (typeof message?.content === "string") return message.content;
  if (Array.isArray(message?.content)) return message.content.map((item) => item?.text || "").join("");
  return body?.choices?.[0]?.text || "";
}

export const llm = {
  type: "llm",
  label: "大模型",
  // 大模型不收原始 HTML，调度层会把内联标签换成 <a0>…</a0> 这类短标记。
  html: false,
  placeholders: true,
  maxItems: 20,
  maxChars: 4000,
  maxItemChars: 4000,
  concurrency: 3,
  minInterval: 0,

  async translate(texts, { to, fetch, config }) {
    if (!config.apiKey && !/localhost|127\.0\.0\.1/.test(config.baseUrl || "")) {
      throw new EngineError("MISSING_KEY", "请先填写大模型 API Key", { fatal: true });
    }
    if (!config.model) throw new EngineError("MISSING_MODEL", "请先填写模型名称", { fatal: true });
    const system = String(config.prompt || DEFAULT_PROMPT).replaceAll("{{to}}", languageEnglishName(to));
    const body = {
      model: config.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: JSON.stringify(Object.fromEntries(texts.map((text, index) => [String(index), text]))) },
      ],
      stream: false,
    };
    const temperature = Number(config.temperature);
    if (config.temperature !== "" && Number.isFinite(temperature)) body.temperature = Math.max(0, Math.min(2, temperature));
    const headers = { "Content-Type": "application/json" };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    const { status, json } = await requestJson(fetch, chatCompletionsUrl(config.baseUrl), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      credentials: "omit",
    }, this.label);
    if (status !== 200 || json?.error) {
      const message = json?.error?.message || json?.message || `HTTP ${status}`;
      throw new EngineError(`LLM_HTTP_${status}`, `大模型：${message}`, {
        status,
        fatal: isAuthStatus(status) || /insufficient|quota|balance|余额/i.test(message),
        retryable: isRetryableStatus(status) || /rate|limit|busy|overload/i.test(message),
      });
    }
    const translations = parseTranslations(messageContent(json), texts.length);
    if (translations.every((value) => value === null)) {
      throw new EngineError("LLM_PARSE", "模型返回的格式无法解析", { retryable: true });
    }
    const errors = translations.map((value) => (value === null ? new EngineError("LLM_PARSE", "模型漏掉了这一段", { retryable: true }) : null));
    const usage = json.usage || {};
    return {
      translations,
      errors,
      usage: { promptTokens: Number(usage.prompt_tokens || 0), completionTokens: Number(usage.completion_tokens || 0) },
    };
  },
};
