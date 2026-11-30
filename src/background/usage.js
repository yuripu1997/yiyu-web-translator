/** 每月用量（只统计大模型 token，供设置页展示）。 */
const KEY = "usage";

function month() {
  return new Date().toISOString().slice(0, 7);
}

let queue = Promise.resolve();

export function recordUsage(serviceId, { promptTokens = 0, completionTokens = 0 } = {}) {
  if (!promptTokens && !completionTokens) return queue;
  queue = queue.then(async () => {
    const { [KEY]: stored } = await chrome.storage.local.get(KEY);
    const usage = stored?.month === month() ? stored : { month: month(), services: {} };
    const entry = usage.services[serviceId] || { promptTokens: 0, completionTokens: 0 };
    entry.promptTokens += promptTokens;
    entry.completionTokens += completionTokens;
    usage.services[serviceId] = entry;
    await chrome.storage.local.set({ [KEY]: usage });
  }).catch(() => {});
  return queue;
}

export async function getUsage() {
  const { [KEY]: stored } = await chrome.storage.local.get(KEY);
  return stored?.month === month() ? stored : { month: month(), services: {} };
}
