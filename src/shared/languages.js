/**
 * 内部统一使用 BCP-47 风格的语言代码，每个引擎在 background/engines/*.js 里做自己的映射。
 */
export const LANGUAGES = [
  { code: "zh-CN", name: "简体中文", english: "Simplified Chinese" },
  { code: "zh-TW", name: "繁體中文", english: "Traditional Chinese" },
  { code: "en", name: "English", english: "English" },
  { code: "ja", name: "日本語", english: "Japanese" },
  { code: "ko", name: "한국어", english: "Korean" },
  { code: "fr", name: "Français", english: "French" },
  { code: "de", name: "Deutsch", english: "German" },
  { code: "es", name: "Español", english: "Spanish" },
  { code: "pt", name: "Português", english: "Portuguese" },
  { code: "it", name: "Italiano", english: "Italian" },
  { code: "ru", name: "Русский", english: "Russian" },
  { code: "ar", name: "العربية", english: "Arabic" },
  { code: "vi", name: "Tiếng Việt", english: "Vietnamese" },
  { code: "th", name: "ไทย", english: "Thai" },
  { code: "id", name: "Bahasa Indonesia", english: "Indonesian" },
  { code: "ms", name: "Bahasa Melayu", english: "Malay" },
  { code: "tr", name: "Türkçe", english: "Turkish" },
  { code: "nl", name: "Nederlands", english: "Dutch" },
  { code: "pl", name: "Polski", english: "Polish" },
  { code: "uk", name: "Українська", english: "Ukrainian" },
  { code: "hi", name: "हिन्दी", english: "Hindi" },
];

const ALIASES = {
  zh: "zh-CN",
  "zh-cn": "zh-CN",
  "zh-hans": "zh-CN",
  "zh-sg": "zh-CN",
  "zh-tw": "zh-TW",
  "zh-hk": "zh-TW",
  "zh-mo": "zh-TW",
  "zh-hant": "zh-TW",
  jp: "ja",
  kr: "ko",
};

/** 把页面 lang、旧版设置或引擎返回的语言代码归一到 LANGUAGES 里的代码；未知语言返回小写主语言。 */
export function normalizeLanguage(code) {
  if (!code || code === "auto") return "";
  const lower = String(code).trim().toLowerCase().replace(/_/g, "-");
  if (ALIASES[lower]) return ALIASES[lower];
  const exact = LANGUAGES.find((item) => item.code.toLowerCase() === lower);
  if (exact) return exact.code;
  const primary = lower.split("-")[0];
  if (primary === "zh") return /hant|tw|hk|mo/.test(lower) ? "zh-TW" : "zh-CN";
  return primary;
}

export function languageName(code) {
  return LANGUAGES.find((item) => item.code === code)?.name || code;
}

export function languageEnglishName(code) {
  return LANGUAGES.find((item) => item.code === code)?.english || code;
}

/** 两个代码是否指同一种书面语（简繁中文视为不同）。 */
export function sameLanguage(a, b) {
  const x = normalizeLanguage(a);
  return Boolean(x) && x === normalizeLanguage(b);
}

/** 输入框命令：/en 你好、/ja 你好 等。 */
const INPUT_COMMANDS = {
  en: "en", 英: "en", 英文: "en", 英语: "en",
  zh: "zh-CN", 中: "zh-CN", 中文: "zh-CN", "zh-cn": "zh-CN",
  zht: "zh-TW", 繁: "zh-TW", 繁中: "zh-TW", "zh-tw": "zh-TW",
  ja: "ja", jp: "ja", 日: "ja", 日语: "ja", 日文: "ja",
  ko: "ko", kr: "ko", 韩: "ko", 韩语: "ko",
  fr: "fr", 法语: "fr", de: "de", 德语: "de", es: "es", 西语: "es",
  ru: "ru", 俄语: "ru", pt: "pt", it: "it", vi: "vi", th: "th", ar: "ar",
};

export function parseInputCommand(value) {
  const text = String(value ?? "");
  const match = text.match(/^\s*\/([^\s/]+)\s+/);
  if (!match) return { target: null, text };
  const target = INPUT_COMMANDS[match[1].toLowerCase()];
  if (!target) return { target: null, text };
  return { target, text: text.slice(match[0].length) };
}
