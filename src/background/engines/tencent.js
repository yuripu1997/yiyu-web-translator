import { buildAuthorization } from "./tencent-sign.js";
import { EngineError, isRetryableStatus, langFor, requestJson } from "./util.js";

const ENDPOINT = "https://tmt.tencentcloudapi.com";
const HOST = "tmt.tencentcloudapi.com";

const FATAL = /^(AuthFailure|UnauthorizedOperation|FailedOperation\.(NoFreeAmount|ServiceIsolate|UserNotRegistered|StopUsing)|OperationDenied)/;
const RETRYABLE = /RequestLimitExceeded|InternalError|ResourceUnavailable|ServiceUnavailable|FailedOperation\.(RequestAiLabErr|ErrorOccurred)/;

export const tencent = {
  type: "tencent",
  label: "腾讯云机器翻译",
  // TextTranslateBatch 不支持 HTML，内联标记由翻译调度层降级为纯文本。
  html: false,
  maxItems: 30,
  maxChars: 1800,
  maxItemChars: 1800,
  // 默认 5 QPS
  concurrency: 1,
  minInterval: 220,
  autoCode: "auto",
  languages: { "zh-CN": "zh", "zh-TW": "zh-TW", ja: "ja", ko: "ko" },

  async translate(texts, { from, to, fetch, config, now = Date.now }) {
    if (!config.secretId || !config.secretKey) {
      throw new EngineError("MISSING_KEY", "请先填写腾讯云 SecretId / SecretKey", { fatal: true });
    }
    const payload = JSON.stringify({ Source: langFor(this, from), Target: langFor(this, to), ProjectId: 0, SourceTextList: texts });
    const timestamp = Math.floor(now() / 1000);
    const authorization = await buildAuthorization({ secretId: config.secretId, secretKey: config.secretKey, payload, timestamp });
    const { status, json } = await requestJson(fetch, ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json; charset=utf-8",
        Host: HOST,
        "X-TC-Action": "TextTranslateBatch",
        "X-TC-Version": "2018-03-21",
        "X-TC-Timestamp": String(timestamp),
        "X-TC-Region": config.region || "ap-guangzhou",
      },
      body: payload,
      credentials: "omit",
    }, this.label);
    const error = json?.Response?.Error;
    if (error || status !== 200) {
      const code = String(error?.Code || `HTTP_${status}`);
      throw new EngineError(`TENCENT_${code}`, `腾讯云：${error?.Message || `HTTP ${status}`}`, {
        status,
        fatal: FATAL.test(code),
        retryable: RETRYABLE.test(code) || isRetryableStatus(status),
      });
    }
    const list = json?.Response?.TargetTextList;
    if (!Array.isArray(list) || list.length !== texts.length) {
      throw new EngineError("TENCENT_MISMATCH", "腾讯云返回的段落数不一致", { retryable: true });
    }
    return { translations: list.map((item) => String(item ?? "")), detected: texts.map(() => json.Response.Source || "") };
  },
};
