import { useEffect, useState } from "preact/hooks";
import { getSettings, normalizeSettings, saveSettings } from "../shared/settings.js";
import iconSvg from "../../assets/brand/icon.svg";

/** 读取并订阅设置；update(patch) 立即写入。 */
export function useSettings() {
  const [settings, setSettings] = useState(null);
  useEffect(() => {
    getSettings().then(setSettings);
    const onChange = (changes, area) => {
      if (area === "local" && changes.settings) setSettings(normalizeSettings(changes.settings.newValue));
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  const update = async (patch) => {
    const next = await saveSettings(patch);
    setSettings(next);
    return next;
  };
  return [settings, update];
}

export function send(message) {
  return chrome.runtime.sendMessage(message).catch((error) => ({ ok: false, error: { message: error.message } }));
}

/**
 * 原地替换扩展文件后（未打包安装、手动升级），浏览器里可能还跑着旧版后台，
 * 新页面发出的消息它都不认识。检测到版本不一致就重载整个扩展。
 */
export async function ensureFreshBackground() {
  const expected = chrome.runtime.getManifest().version;
  const response = await chrome.runtime.sendMessage({ type: "yy:version" }).catch(() => null);
  if (response?.version === expected) return true;
  const key = "yy-reloaded-for";
  if (sessionStorage.getItem(key) === expected) return false;
  sessionStorage.setItem(key, expected);
  chrome.runtime.reload();
  return false;
}

export function Logo({ size = 20 }) {
  return <span class="logo" style={{ width: size, height: size, display: "inline-flex" }} dangerouslySetInnerHTML={{ __html: iconSvg.replace("<svg ", `<svg width="${size}" height="${size}" aria-hidden="true" `) }} />;
}

export function Segmented({ value, options, onChange, label }) {
  return (
    <div class="seg" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button type="button" key={key} aria-pressed={String(value === key)} onClick={() => value !== key && onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export const Icon = {
  gear: (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
      <path d="M8.6 2.6h2.8l.4 2 1.4.8 1.9-.7 1.4 2.4-1.5 1.3v1.6l1.5 1.3-1.4 2.4-1.9-.7-1.4.8-.4 2H8.6l-.4-2-1.4-.8-1.9.7-1.4-2.4L5 10.8V9.2L3.5 7.9l1.4-2.4 1.9.7 1.4-.8z" stroke-linejoin="round" />
      <circle cx="10" cy="10" r="2.3" />
    </svg>
  ),
  swap: (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 7h12l-3-3M16 13H4l3 3" />
    </svg>
  ),
  chevron: (
    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m7 5 5 5-5 5" />
    </svg>
  ),
  drag: (
    <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
      <circle cx="4" cy="4" r="1.2" /><circle cx="8" cy="4" r="1.2" /><circle cx="4" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="4" cy="12" r="1.2" /><circle cx="8" cy="12" r="1.2" />
    </svg>
  ),
};
