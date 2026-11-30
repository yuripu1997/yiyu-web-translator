import { normalizeLanguage } from "./languages.js";

export const SCHEMA_VERSION = 2;

/** 内置免费引擎，始终存在、不可删除。 */
export const BUILTIN_SERVICES = [
  { id: "google", type: "google", name: "Google 翻译", enabled: true, config: {} },
  { id: "microsoft", type: "microsoft", name: "微软翻译", enabled: true, config: {} },
];

export const SERVICE_TYPES = {
  google: { name: "Google 翻译", free: true },
  microsoft: { name: "微软翻译", free: true },
  alibaba: { name: "阿里云机器翻译", fields: ["accessKeyId", "accessKeySecret"] },
  tencent: { name: "腾讯云机器翻译", fields: ["secretId", "secretKey"] },
  deepl: { name: "DeepL", fields: ["apiKey"] },
  azure: { name: "Azure Translator", fields: ["apiKey"] },
  llm: { name: "大模型（OpenAI 兼容）", fields: ["baseUrl", "apiKey", "model"] },
};

export const SERVICE_DEFAULTS = {
  alibaba: { accessKeyId: "", accessKeySecret: "", endpoint: "https://mt.cn-hangzhou.aliyuncs.com/" },
  tencent: { secretId: "", secretKey: "", region: "ap-guangzhou" },
  deepl: { apiKey: "" },
  azure: { apiKey: "", region: "", endpoint: "https://api.cognitive.microsofttranslator.com" },
  llm: { baseUrl: "", apiKey: "", model: "", temperature: 0.2, prompt: "" },
};

export const THEMES = ["none", "underline", "dashed", "highlight", "weak", "quote", "mask"];

export const DEFAULT_SETTINGS = {
  schemaVersion: SCHEMA_VERSION,
  targetLang: "zh-CN",
  sourceLang: "auto",
  activeService: "google",
  fallback: true,
  services: BUILTIN_SERVICES,
  displayMode: "bilingual", // bilingual | translation
  theme: "none",
  translationColor: "",
  translateShortText: true,
  skipSameLanguage: true,
  autoTranslate: false,
  alwaysTranslate: [],
  neverTranslate: [],
  floatingBall: true,
  floatingBallTop: 0.62,
  hoverTranslate: true,
  hoverModifier: "Shift", // Shift | Alt | Control
  selectionTranslate: true,
  inputTranslate: true,
  inputTarget: "en",
  cache: true,
  debug: false,
  // 只代理翻译服务的接口（PAC 匹配域名），不影响浏览网页
  proxy: { enabled: false, address: "" },
};

const LEGACY_PROVIDER_FIELDS = {
  alibaba: { alibabaAccessKeyId: "accessKeyId", alibabaAccessKeySecret: "accessKeySecret", alibabaEndpoint: "endpoint" },
  tencent: { secretId: "secretId", secretKey: "secretKey", region: "region" },
  deepl: { deeplApiKey: "apiKey" },
  azure: { azureApiKey: "apiKey", azureRegion: "region", azureEndpoint: "endpoint" },
  llm: { llmBaseUrl: "baseUrl", llmApiKey: "apiKey", llmModel: "model", llmTemperature: "temperature" },
};

function splitDomains(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value || "").split(/[\n,;\s]+/).map((item) => item.trim()).filter(Boolean);
}

export function normalizeService(service, index = 0) {
  const type = SERVICE_TYPES[service?.type] ? service.type : null;
  if (!type) return null;
  const builtin = BUILTIN_SERVICES.find((item) => item.id === service.id);
  return {
    id: String(service.id || `${type}-${index + 1}`),
    type,
    name: String(service.name || builtin?.name || SERVICE_TYPES[type].name),
    enabled: service.enabled !== false,
    config: { ...(SERVICE_DEFAULTS[type] || {}), ...(service.config || {}) },
  };
}

function normalizeServices(list) {
  const services = [];
  const seen = new Set();
  for (const [index, raw] of (Array.isArray(list) ? list : []).entries()) {
    const service = normalizeService(raw, index);
    if (!service || seen.has(service.id)) continue;
    seen.add(service.id);
    services.push(service);
  }
  for (const builtin of BUILTIN_SERVICES) {
    if (!seen.has(builtin.id)) services.push({ ...builtin, config: {} });
  }
  return services;
}

/** v1（译屿 0.1.x）→ v2。MyMemory / LibreTranslate 已移除，其连接丢弃。 */
export function migrateLegacy(old = {}) {
  const services = [];
  const legacyProfiles = Array.isArray(old.profiles) && old.profiles.length
    ? old.profiles
    : old.provider ? [{ id: "profile_default", provider: old.provider, config: old }] : [];
  for (const profile of legacyProfiles) {
    const fields = LEGACY_PROVIDER_FIELDS[profile?.provider];
    if (!fields) continue;
    const config = {};
    for (const [from, to] of Object.entries(fields)) {
      const value = profile.config?.[from] ?? old[from];
      if (value !== undefined && value !== "") config[to] = value;
    }
    services.push({
      id: String(profile.id || `${profile.provider}-${services.length + 1}`),
      type: profile.provider,
      name: String(profile.name || SERVICE_TYPES[profile.provider].name).replace(/ · (配置|默认)$/, ""),
      enabled: profile.enabled !== false,
      config,
    });
  }
  const configured = services.filter((service) => isServiceConfigured(normalizeService(service)));
  const active = configured.find((service) => service.id === old.activeProfileId) || configured[0];
  const legacyTarget = normalizeLanguage(old.targetLang);
  return {
    ...DEFAULT_SETTINGS,
    targetLang: legacyTarget || DEFAULT_SETTINGS.targetLang,
    sourceLang: old.sourceLang && old.sourceLang !== "auto" ? normalizeLanguage(old.sourceLang) : "auto",
    activeService: active?.id || "google",
    fallback: old.autoFallback !== false,
    services: normalizeServices([...BUILTIN_SERVICES, ...services]),
    displayMode: old.displayMode === "translation" ? "translation" : "bilingual",
    translationColor: old.translationColor || "",
    translateShortText: old.translateUi !== false,
    skipSameLanguage: old.sameLangCheck !== false,
    autoTranslate: Boolean(old.autoTranslate),
    alwaysTranslate: splitDomains(old.alwaysTranslateDomains),
    neverTranslate: splitDomains(old.neverTranslateDomains),
    floatingBall: Boolean(old.showFloatingBall ?? DEFAULT_SETTINGS.floatingBall),
    hoverTranslate: old.hoverTranslate !== false,
    selectionTranslate: old.selectionTranslate !== false,
    inputTranslate: old.inputTranslate !== false,
    cache: old.cacheEnabled !== false,
  };
}

/** 读到的任意版本设置 → 完整的 v2 设置（纯函数，不写存储）。 */
export function normalizeSettings(raw) {
  if (!raw || typeof raw !== "object") return structuredClone(DEFAULT_SETTINGS);
  const base = raw.schemaVersion === SCHEMA_VERSION ? raw : migrateLegacy(raw);
  const settings = { ...DEFAULT_SETTINGS, ...base, schemaVersion: SCHEMA_VERSION };
  settings.services = normalizeServices(settings.services);
  settings.targetLang = normalizeLanguage(settings.targetLang) || DEFAULT_SETTINGS.targetLang;
  settings.sourceLang = settings.sourceLang === "auto" ? "auto" : normalizeLanguage(settings.sourceLang) || "auto";
  settings.alwaysTranslate = splitDomains(settings.alwaysTranslate);
  settings.neverTranslate = splitDomains(settings.neverTranslate);
  if (!THEMES.includes(settings.theme)) settings.theme = "none";
  if (!settings.services.some((service) => service.id === settings.activeService)) settings.activeService = "google";
  const proxy = settings.proxy && typeof settings.proxy === "object" ? settings.proxy : {};
  settings.proxy = { enabled: Boolean(proxy.enabled), address: String(proxy.address || "") };
  return settings;
}

export function isServiceConfigured(service) {
  if (!service) return false;
  const fields = SERVICE_TYPES[service.type]?.fields || [];
  return fields.every((field) => String(service.config?.[field] ?? "").trim());
}

export function getService(settings, id = settings.activeService) {
  return settings.services.find((service) => service.id === id) || settings.services[0];
}

/** 回退链：当前服务 → 其他已启用且配置完整的服务（按列表顺序）→ 内置免费引擎。 */
export function serviceChain(settings, preferredId = settings.activeService) {
  const first = getService(settings, preferredId);
  const chain = [first];
  if (settings.fallback === false) return chain;
  const usable = settings.services.filter((service) =>
    service.id !== first.id && service.enabled && isServiceConfigured(service));
  const paid = usable.filter((service) => !SERVICE_TYPES[service.type].free);
  const free = usable.filter((service) => SERVICE_TYPES[service.type].free);
  return [...chain, ...paid, ...free];
}

const STORAGE_KEY = "settings";

function storage() {
  return typeof chrome !== "undefined" ? chrome.storage?.local : null;
}

export async function getSettings() {
  const local = storage();
  if (!local) return structuredClone(DEFAULT_SETTINGS);
  const { [STORAGE_KEY]: raw } = await local.get(STORAGE_KEY);
  return normalizeSettings(raw);
}

/** 浅合并后整体写入；patch 也可以是 (settings) => patch。 */
export async function saveSettings(patch) {
  const current = await getSettings();
  const delta = typeof patch === "function" ? patch(current) : patch;
  const next = normalizeSettings({ ...current, ...delta });
  await storage()?.set({ [STORAGE_KEY]: next });
  return next;
}

/** 后台安装/更新时调用：把旧版设置迁移成 v2 并写回（只在需要时写，避免覆盖并发写入）。 */
export async function migrateStoredSettings() {
  const local = storage();
  if (!local) return null;
  const { [STORAGE_KEY]: raw } = await local.get(STORAGE_KEY);
  if (raw?.schemaVersion === SCHEMA_VERSION) return raw;
  const next = normalizeSettings(raw);
  await local.set({ [STORAGE_KEY]: next });
  return next;
}

export function isDomainMatch(hostname, patterns) {
  if (!hostname) return false;
  const host = hostname.toLowerCase();
  return splitDomains(patterns).some((item) => {
    const pattern = item.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^\*\./, "");
    return Boolean(pattern) && (host === pattern || host.endsWith(`.${pattern}`));
  });
}

/** "always" | "never" | "default" */
export function siteRule(hostname, settings) {
  if (isDomainMatch(hostname, settings.neverTranslate)) return "never";
  if (isDomainMatch(hostname, settings.alwaysTranslate)) return "always";
  return "default";
}

export function withSiteRule(settings, hostname, rule) {
  const host = String(hostname || "").toLowerCase();
  const drop = (list) => list.filter((item) => item.toLowerCase().replace(/^\*\./, "") !== host);
  const alwaysTranslate = drop(settings.alwaysTranslate);
  const neverTranslate = drop(settings.neverTranslate);
  if (rule === "always") alwaysTranslate.push(host);
  if (rule === "never") neverTranslate.push(host);
  return { alwaysTranslate, neverTranslate };
}
