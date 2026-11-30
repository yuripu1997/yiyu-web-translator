const SCRIPTS = {
  han: /\p{Script=Han}/u,
  kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  hangul: /\p{Script=Hangul}/u,
  latin: /\p{Script=Latin}/u,
  cyrillic: /\p{Script=Cyrillic}/u,
  arabic: /\p{Script=Arabic}/u,
  thai: /\p{Script=Thai}/u,
  devanagari: /\p{Script=Devanagari}/u,
};

export function scriptCounts(text) {
  const counts = { han: 0, kana: 0, hangul: 0, latin: 0, cyrillic: 0, arabic: 0, thai: 0, devanagari: 0, total: 0 };
  for (const char of String(text)) {
    if (!/\p{L}/u.test(char)) continue;
    counts.total += 1;
    for (const [name, pattern] of Object.entries(SCRIPTS)) {
      if (pattern.test(char)) {
        counts[name] += 1;
        break;
      }
    }
  }
  return counts;
}

/**
 * 不调用接口、仅凭文字系统判断「这段已经是目标语言」。
 * 只对文字系统能区分的目标语言下结论；拉丁字母语言之间交给引擎检测。
 */
export function looksLikeTarget(text, target) {
  const c = scriptCounts(text);
  if (!c.total) return true;
  const share = (n) => n / c.total;
  const primary = String(target).split("-")[0];
  switch (primary) {
    case "zh":
      return share(c.han) > 0.6 && c.kana === 0;
    case "ja":
      return c.kana > 0 && share(c.kana + c.han) > 0.6;
    case "ko":
      return share(c.hangul) > 0.6;
    case "ru":
    case "uk":
      return share(c.cyrillic) > 0.8;
    case "ar":
      return share(c.arabic) > 0.8;
    case "th":
      return share(c.thai) > 0.8;
    case "hi":
      return share(c.devanagari) > 0.8;
    default:
      return false;
  }
}

/** 页面主要语言：优先浏览器的语言检测，其次 <html lang>。 */
export async function detectPageLanguage(doc, detect = globalThis.chrome?.i18n?.detectLanguage) {
  const sample = (doc.body?.innerText || "").replace(/\s+/g, " ").slice(0, 3000);
  if (detect && sample.length > 40) {
    try {
      const result = await new Promise((resolve) => detect(sample, resolve));
      const top = result?.languages?.[0];
      if (result?.isReliable && top?.language && top.language !== "und") return top.language;
    } catch {
      // 退回 lang 属性
    }
  }
  return doc.documentElement.lang || "";
}
