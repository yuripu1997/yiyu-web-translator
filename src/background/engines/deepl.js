import { EngineError, isAuthStatus, isRetryableStatus, langFor, requestJson } from "./util.js";

export const deepl = {
  type: "deepl",
  label: "DeepL",
  html: true,
  maxItems: 50,
  maxChars: 20000,
  maxItemChars: 5000,
  concurrency: 2,
  minInterval: 100,
  autoCode: "",
  languages: {
    "zh-CN": "ZH-HANS", "zh-TW": "ZH-HANT", en: "EN-US", pt: "PT-BR", ja: "JA", ko: "KO",
  },

  async translate(texts, { from, to, fetch, config }) {
    if (!config.apiKey) throw new EngineError("MISSING_KEY", "请先填写 DeepL API Key", { fatal: true });
    // DeepL Free 的 Key 以 :fx 结尾
    const url = /:fx$/.test(config.apiKey.trim()) ?"https://api-free.deepl.com/v2/translate" : "https://api.deepl.com/v2/translate";
    const target = langFor(this, to).toUpperCase();
    const payload = { text: texts, target_lang: target, tag_handling: "html", preserve_formatting: true };
    const source = langFor(this, from);
    // 源语言只接受主语言代码（ZH 而不是 ZH-HANS）
    if (source) payload.source_lang = source.split("-")[0].toUpperCase();
    const { status, json } = await requestJson(fetch, url, {
      method: "POST",
      headers: { Authorization: `DeepL-Auth-Key ${config.apiKey.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "omit",
    }, this.label);
    if (status !== 200) {
      const message = json?.message || (status === 456 ? "本月额度已用完" : `HTTP ${status}`);
      throw new EngineError(`DEEPL_HTTP_${status}`, `DeepL：${message}`, {
        status,
        fatal: isAuthStatus(status) || status === 456,
        retryable: isRetryableStatus(status),
      });
    }
    const list = json?.translations;
    if (!Array.isArray(list) || list.length !== texts.length) {
      throw new EngineError("DEEPL_MISMATCH", "DeepL 返回的段落数不一致", { retryable: true });
    }
    return {
      translations: list.map((item) => String(item?.text ?? "")),
      detected: list.map((item) => String(item?.detected_source_language || "").toLowerCase()),
    };
  },
};
