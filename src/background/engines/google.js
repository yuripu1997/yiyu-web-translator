import { EngineError, isRetryableStatus, langFor, requestJson } from "./util.js";

// Chrome 内置网页翻译使用的接口：批量、保留 HTML 标签、返回检测到的源语言。
const ENDPOINT = "https://translate-pa.googleapis.com/v1/translateHtml";
const API_KEY = "AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520";

export const google = {
  type: "google",
  label: "Google 翻译",
  html: true,
  maxItems: 64,
  maxChars: 5000,
  maxItemChars: 5000,
  concurrency: 4,
  minInterval: 0,
  autoCode: "auto",
  languages: { "zh-CN": "zh-CN", "zh-TW": "zh-TW" },

  async translate(texts, { from, to, fetch }) {
    const { status, json } = await requestJson(fetch, ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json+protobuf", "X-Goog-API-Key": API_KEY },
      body: JSON.stringify([[texts, langFor(this, from), langFor(this, to)], "te_lib"]),
      credentials: "omit",
    }, this.label);
    if (status !== 200 || !Array.isArray(json?.[0])) {
      throw new EngineError(`GOOGLE_HTTP_${status}`, `Google 翻译暂时不可用（HTTP ${status}）`, {
        status,
        retryable: isRetryableStatus(status) || status === 0,
      });
    }
    if (json[0].length !== texts.length) {
      throw new EngineError("GOOGLE_MISMATCH", "Google 翻译返回的段落数不一致", { retryable: true });
    }
    return {
      translations: json[0].map((item) => String(item ?? "")),
      detected: Array.isArray(json[1]) ? json[1].map(String) : [],
    };
  },
};
