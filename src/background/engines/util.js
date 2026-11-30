export class EngineError extends Error {
  /**
   * @param {string} code 机器可读的错误码
   * @param {string} message 给用户看的说明
   * @param {{retryable?: boolean, status?: number, fatal?: boolean}} options
   *   retryable：同一引擎稍后重试可能成功（限流、网络、5xx）
   *   fatal：该引擎本次不可用（缺少凭证、鉴权失败、欠费），立刻切换下一个引擎
   */
  constructor(code, message, { retryable = false, status = 0, fatal = false } = {}) {
    super(message || code);
    this.name = "EngineError";
    this.code = code;
    this.retryable = retryable;
    this.status = status;
    this.fatal = fatal;
  }
}

export function isRetryableStatus(status) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

export function isAuthStatus(status) {
  return status === 401 || status === 403;
}

/** fetch + JSON 解析 + 统一错误。label 用于错误文案，例如「Google 翻译」。 */
export async function requestJson(fetchImpl, url, init, label) {
  let response;
  try {
    response = await fetchImpl(url, init);
  } catch (error) {
    if (error?.name === "AbortError" || init?.signal?.aborted) throw error;
    throw new EngineError("NETWORK_ERROR", `${label} 网络请求失败`, { retryable: true });
  }
  const status = response.status || 0;
  const raw = await response.text();
  let json = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    // 留给调用方按 HTTP 状态判断
  }
  return { response, status, json, raw };
}

/** 内部语言代码 → 各引擎代码。 */
export function langFor(engine, code) {
  if (!code || code === "auto") return engine.autoCode ?? "auto";
  return engine.languages?.[code] ?? code;
}
