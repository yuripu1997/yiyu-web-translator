import { google } from "./google.js";
import { microsoft } from "./microsoft.js";
import { alibaba } from "./alibaba.js";
import { tencent } from "./tencent.js";
import { deepl } from "./deepl.js";
import { azure } from "./azure.js";
import { llm } from "./llm.js";

/**
 * 引擎接口：
 *   html          是否原样接受/返回 HTML 内联标签
 *   placeholders  是否理解 <a0>…</a0> 这类短标记（大模型）
 *   maxItems / maxChars / maxItemChars  单次请求上限
 *   concurrency / minInterval           并发与节流
 *   translate(texts, { from, to, fetch, config, signal })
 *     → { translations: (string|null)[], errors?: (Error|null)[], detected?: string[], usage? }
 */
export const ENGINES = { google, microsoft, alibaba, tencent, deepl, azure, llm };

export function engineFor(type) {
  return ENGINES[type] || google;
}
