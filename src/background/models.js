import { EngineError } from "./engines/util.js";

/** 从 OpenAI 兼容的 GET /models 读取模型列表。 */
export async function listModels({ baseUrl, apiKey }, { fetchImpl = fetch } = {}) {
  const root = String(baseUrl || "").trim().replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  if (!/^https?:\/\//i.test(root)) throw new EngineError("INVALID_BASE_URL", "接口地址需要以 http:// 或 https:// 开头");
  const headers = { Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  let response;
  try {
    response = await fetchImpl(`${root}/models`, { headers, credentials: "omit" });
  } catch {
    throw new EngineError("NETWORK_ERROR", "无法连接模型接口");
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new EngineError(`MODELS_HTTP_${response.status}`, json?.error?.message || `模型接口返回 HTTP ${response.status}`);
  }
  const list = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : Array.isArray(json) ? json : [];
  return [...new Set(list.map((item) => (typeof item === "string" ? item : item?.id || item?.name)).filter(Boolean))].sort();
}
