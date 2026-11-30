import { EngineError, isAuthStatus, isRetryableStatus, langFor, requestJson } from "./util.js";

export const azure = {
  type: "azure",
  label: "Azure Translator",
  html: true,
  maxItems: 100,
  maxChars: 9000,
  maxItemChars: 9000,
  concurrency: 2,
  minInterval: 100,
  autoCode: "",
  languages: { "zh-CN": "zh-Hans", "zh-TW": "zh-Hant" },

  async translate(texts, { from, to, fetch, config }) {
    if (!config.apiKey) throw new EngineError("MISSING_KEY", "请先填写 Azure Translator Key", { fatal: true });
    const endpoint = String(config.endpoint || "https://api.cognitive.microsofttranslator.com").replace(/\/+$/, "");
    const params = new URLSearchParams({ "api-version": "3.0", to: langFor(this, to), textType: "html" });
    const source = langFor(this, from);
    if (source) params.set("from", source);
    const headers = { "Ocp-Apim-Subscription-Key": config.apiKey, "Content-Type": "application/json; charset=UTF-8" };
    if (config.region) headers["Ocp-Apim-Subscription-Region"] = config.region;
    const { status, json } = await requestJson(fetch, `${endpoint}/translate?${params}`, {
      method: "POST",
      headers,
      body: JSON.stringify(texts.map((text) => ({ Text: text }))),
      credentials: "omit",
    }, this.label);
    if (status !== 200) {
      throw new EngineError(`AZURE_HTTP_${status}`, `Azure：${json?.error?.message || `HTTP ${status}`}`, {
        status,
        fatal: isAuthStatus(status),
        retryable: isRetryableStatus(status),
      });
    }
    if (!Array.isArray(json) || json.length !== texts.length) {
      throw new EngineError("AZURE_MISMATCH", "Azure 返回的段落数不一致", { retryable: true });
    }
    return {
      translations: json.map((item) => String(item?.translations?.[0]?.text ?? "")),
      detected: json.map((item) => item?.detectedLanguage?.language || ""),
    };
  },
};
