import { EngineError, isRetryableStatus, langFor, requestJson } from "./util.js";

// Bing 网页翻译器接口：先从 bing.com/translator 读取 IG/IID/token，再调用 ttranslatev3。
// 单次请求上限约 1000 字符；多段用 <div s=N> 包起来合并成一次请求，返回时按标记拆回。
const PAGE = "https://www.bing.com/translator";
const ENDPOINT = "https://www.bing.com/ttranslatev3";

let session = null;
let sessionPromise = null;

async function getSession(fetch, { refresh = false } = {}) {
  if (!refresh && session && Date.now() < session.expiresAt) return session;
  if (!refresh && sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    let html;
    try {
      const response = await fetch(PAGE, { credentials: "omit" });
      html = await response.text();
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      throw new EngineError("NETWORK_ERROR", "微软翻译网络请求失败", { retryable: true });
    }
    const ig = html.match(/IG:"([A-F0-9]+)"/)?.[1];
    const iid = html.match(/data-iid="(translator\.\d+)"/)?.[1];
    const helper = html.match(/params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)/);
    if (!ig || !helper) throw new EngineError("MICROSOFT_TOKEN", "微软翻译暂时不可用（无法获取令牌）", { retryable: true });
    const ttl = Math.min(Number(helper[3]) || 3_600_000, 3_600_000);
    session = { ig, iid: iid || "translator.5028", key: helper[1], token: helper[2], expiresAt: Date.now() + ttl - 60_000 };
    return session;
  })().finally(() => {
    sessionPromise = null;
  });
  return sessionPromise;
}

export function resetMicrosoftSession() {
  session = null;
}

const SEGMENT = /<div s=(\d+)>([\s\S]*?)<\/div>/g;

export const microsoft = {
  type: "microsoft",
  label: "微软翻译",
  html: true,
  // 上限约 1000 字符（含合并时每段的 <div s=N></div> 包装）。
  // 该接口耗时随文本长度线性增长，小批量 + 较高并发首屏更快。
  maxItems: 8,
  maxChars: 450,
  maxItemChars: 900,
  itemOverhead: 22,
  concurrency: 6,
  minInterval: 60,
  autoCode: "auto-detect",
  languages: { "zh-CN": "zh-Hans", "zh-TW": "zh-Hant", pt: "pt", no: "nb" },

  async translate(texts, { from, to, fetch }, attempt = 0) {
    const current = await getSession(fetch, { refresh: attempt > 0 });
    const text = texts.length === 1 ? texts[0] : texts.map((item, index) => `<div s=${index}>${item}</div>`).join("");
    const body = new URLSearchParams({
      fromLang: langFor(this, from),
      to: langFor(this, to),
      text,
      token: current.token,
      key: current.key,
    });
    const url = `${ENDPOINT}?isVertical=1&IG=${current.ig}&IID=${current.iid}`;
    const { status, json } = await requestJson(fetch, url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      credentials: "omit",
    }, this.label);

    if ((status === 401 || json?.ShowCaptcha !== undefined) && attempt === 0) {
      resetMicrosoftSession();
      return this.translate(texts, { from, to, fetch }, 1);
    }
    if (json?.statusCode === 400) {
      // 多段合并超长时由调度层拆小重试；单段仍失败才算真正的错误
      throw texts.length > 1
        ? new EngineError("MICROSOFT_TOO_LONG", "微软翻译单次请求过长", { retryable: true })
        : new EngineError("MICROSOFT_REJECTED", "微软翻译无法翻译这段内容");
    }
    if (status !== 200 || !Array.isArray(json)) {
      throw new EngineError(`MICROSOFT_HTTP_${status}`, `微软翻译暂时不可用（HTTP ${status}）`, {
        status,
        retryable: isRetryableStatus(status) || status === 401,
      });
    }
    const output = String(json[0]?.translations?.[0]?.text ?? "");
    const detected = json[0]?.detectedLanguage?.language || "";
    if (texts.length === 1) return { translations: [output], detected: [detected] };

    const translations = texts.map(() => null);
    for (const [, index, value] of output.matchAll(SEGMENT)) translations[Number(index)] = value.trim();
    if (translations.some((value) => value === null)) {
      throw new EngineError("MICROSOFT_MISMATCH", "微软翻译返回的段落数不一致", { retryable: true });
    }
    const detectedList = texts.map(() => detected);
    // 合并请求只检测一次语言：混在其中的其他语言段落会原样返回，单独再翻一次。
    if (langFor(this, from) === this.autoCode) {
      const unchanged = texts.map((text, index) => (translations[index] === text.trim() ? index : -1)).filter((index) => index >= 0).slice(0, 6);
      for (const index of unchanged) {
        const single = await this.translate([texts[index]], { from, to, fetch });
        translations[index] = single.translations[0];
        detectedList[index] = single.detected[0];
      }
    }
    return { translations, detected: detectedList };
  },
};
