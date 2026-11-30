import { EngineError, isRetryableStatus, langFor, requestJson } from "./util.js";

const encoder = new TextEncoder();

export function alibabaPercentEncode(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function canonicalQuery(params) {
  return Object.keys(params)
    .filter((key) => key !== "Signature" && params[key] !== undefined && params[key] !== null)
    .sort()
    .map((key) => `${alibabaPercentEncode(key)}=${alibabaPercentEncode(params[key])}`)
    .join("&");
}

/** 阿里云 RPC 签名 V1（HMAC-SHA1）。 */
export async function signAlibabaRpc(params, accessKeySecret, method = "POST") {
  const stringToSign = `${method.toUpperCase()}&%2F&${alibabaPercentEncode(canonicalQuery(params))}`;
  const key = await crypto.subtle.importKey("raw", encoder.encode(`${accessKeySecret}&`), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(stringToSign)));
  return btoa(String.fromCharCode(...signature));
}

const FATAL = /^(InvalidAccessKeyId|SignatureDoesNotMatch|Forbidden|InvalidTimeStamp|System\.(SubNotPermission|subNotPermission|AccountNotActivated|AccountNotActivatedOrInArrears|SubServiceFailed))|NotActivated|Arrears|UserNotAuthorized|NoPermission/i;
const RETRYABLE = /Throttling|ServiceUnavailable|InternalError|System\.(RequestTimeOut|Error|TranslateServiceCallFailed|unknownError|UnknownError)|^1(01|02|12|99)$/i;

const HINTS = [
  [/SignatureDoesNotMatch/i, "AccessKey Secret 不正确（与 AccessKey ID 不匹配）"],
  [/InvalidAccessKeyId/i, "AccessKey ID 不存在或已被删除"],
  [/InvalidTimeStamp/i, "本机时间不准，请校准系统时间"],
  [/NotActivated|AccountNotActivated/i, "还没有开通机器翻译服务"],
  [/Arrears/i, "账户欠费或免费额度已用完"],
  [/SubNotPermission|NoPermission|Forbidden\.RAM|UserNotAuthorized/i, "这个 AccessKey 没有机器翻译权限（需要 AliyunMTFullAccess）"],
  [/Throttling/i, "请求过于频繁，正在重试"],
];

function errorFrom(code, message, status) {
  const text = String(code || "");
  const fatal = FATAL.test(text) || (status === 403 && !RETRYABLE.test(text));
  const hint = HINTS.find(([pattern]) => pattern.test(text))?.[1] || String(message || "").split(/server string to sign/i)[0].trim();
  return new EngineError(`ALIBABA_${text || status}`, `阿里云：${hint || `HTTP ${status}`}`, {
    status,
    fatal,
    retryable: !fatal && (RETRYABLE.test(text) || isRetryableStatus(status)),
  });
}

export const alibaba = {
  type: "alibaba",
  label: "阿里云机器翻译",
  html: true,
  maxItems: 50,
  maxChars: 7600,
  maxItemChars: 1000,
  // 默认 QPS 50；保守一点，避免多个标签页同时翻译时触发限流。
  concurrency: 3,
  minInterval: 60,
  autoCode: "auto",
  languages: { "zh-CN": "zh", "zh-TW": "zh-tw" },

  validate(config) {
    if (!config.accessKeyId || !config.accessKeySecret) {
      throw new EngineError("MISSING_KEY", "请先填写阿里云 AccessKey", { fatal: true });
    }
  },

  async translate(texts, { from, to, fetch, config, now = Date.now }) {
    this.validate(config);
    const source = Object.fromEntries(texts.map((text, index) => [String(index), text]));
    const params = {
      AccessKeyId: config.accessKeyId,
      Action: "GetBatchTranslate",
      Format: "JSON",
      SignatureMethod: "HMAC-SHA1",
      SignatureNonce: crypto.randomUUID(),
      SignatureVersion: "1.0",
      Timestamp: new Date(now()).toISOString().replace(/\.\d{3}Z$/, "Z"),
      Version: "2018-10-12",
      ApiType: "translate_standard",
      FormatType: "html",
      Scene: "general",
      SourceLanguage: langFor(this, from),
      TargetLanguage: langFor(this, to),
      SourceText: JSON.stringify(source),
    };
    params.Signature = await signAlibabaRpc(params, config.accessKeySecret);
    const { status, json } = await requestJson(fetch, config.endpoint || "https://mt.cn-hangzhou.aliyuncs.com/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
      body: new URLSearchParams(params).toString(),
      credentials: "omit",
    }, this.label);

    const code = String(json?.Code ?? "");
    if (status !== 200 || (code && code !== "200")) {
      throw errorFrom(code, json?.Message, status);
    }
    const list = Array.isArray(json?.TranslatedList) ? json.TranslatedList : [];
    const translations = texts.map(() => null);
    const errors = texts.map(() => null);
    const detected = texts.map(() => "");
    for (const item of list) {
      const index = Number(item?.index);
      if (!Number.isInteger(index) || index < 0 || index >= texts.length) continue;
      if (String(item.code ?? "200") !== "200") {
        errors[index] = errorFrom(item.code, item.message || "该段翻译失败", status);
        continue;
      }
      translations[index] = String(item.translated ?? "");
      detected[index] = item.detectedLanguage || "";
    }
    texts.forEach((_, index) => {
      if (translations[index] === null && !errors[index]) {
        errors[index] = new EngineError("ALIBABA_MISSING_ITEM", "阿里云未返回该段译文", { retryable: true });
      }
    });
    return { translations, errors, detected };
  },
};
