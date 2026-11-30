import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { LANGUAGES } from "../shared/languages.js";
import { MSG, PAGE_STATUS } from "../shared/messages.js";
import { isServiceConfigured, SERVICE_TYPES, siteRule, withSiteRule } from "../shared/settings.js";
import { ensureFreshBackground, Icon, Logo, Segmented, send, useSettings } from "../ui/shared.jsx";

const version = chrome.runtime.getManifest().version;

function useActiveTab() {
  const [tab, setTab] = useState(null);
  useEffect(() => {
    chrome.tabs.query({ active: true, currentWindow: true }).then(([active]) => setTab(active || null));
  }, []);
  return tab;
}

function hostOf(url) {
  try {
    const parsed = new URL(url);
    return /^https?:|^file:/.test(parsed.protocol) ? parsed.hostname || "本地文件" : "";
  } catch {
    return "";
  }
}

/** 订阅页面状态：内容脚本每次变化都会推给后台，这里收后台转发的消息并低频兜底查询。 */
function usePageState(tab) {
  const [state, setState] = useState(null);
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    if (!tab?.id) return undefined;
    let alive = true;
    const refresh = async () => {
      const response = await send({ type: MSG.GET_TAB_STATE, tabId: tab.id });
      if (alive && response?.ok) setState(response.state);
    };
    refresh();
    const onMessage = (message, sender) => {
      if (message?.type === MSG.PAGE_STATE && sender.tab?.id === tab.id && (sender.frameId ?? 0) === 0) setState(message.state);
    };
    chrome.runtime.onMessage.addListener(onMessage);
    const timer = setInterval(refresh, 1500);
    setSupported(Boolean(hostOf(tab.url)));
    return () => {
      alive = false;
      clearInterval(timer);
      chrome.runtime.onMessage.removeListener(onMessage);
    };
  }, [tab?.id]);
  return [state, setState, supported];
}

function StatusLine({ state, onRetry, error }) {
  if (error) {
    return <div class="status err"><span class="dot err" />{error}</div>;
  }
  if (!state || state.status === PAGE_STATUS.IDLE) return null;
  if (state.status === PAGE_STATUS.TRANSLATING) {
    return (
      <div class="status">
        <span class="spinner" aria-hidden="true" />
        <span>正在翻译{state.translated ? ` · 已完成 ${state.translated} 段` : "…"}</span>
      </div>
    );
  }
  if (state.status === PAGE_STATUS.ERROR) {
    return (
      <div class="status err">
        <span class="dot err" />
        <span class="grow">{state.error?.message || "翻译失败"}</span>
        <button type="button" class="link" onClick={onRetry}>重试</button>
      </div>
    );
  }
  if (state.failed) {
    return (
      <div class="status">
        <span class="dot warn" />
        <span class="grow">已翻译 {state.translated} 段，{state.failed} 段失败</span>
        <button type="button" class="link" onClick={onRetry}>重试</button>
      </div>
    );
  }
  if (!state.translated) {
    return <div class="status"><span class="dot" /><span>{state.sameLanguage ? "页面已是目标语言" : "没有找到需要翻译的内容"}</span></div>;
  }
  return (
    <div class="status">
      <span class="dot ok" />
      <span class="grow">已翻译 {state.translated} 段{state.fallback ? ` · 已改用${state.fallback}` : ""}</span>
    </div>
  );
}

function App() {
  const [settings, update] = useSettings();
  const tab = useActiveTab();
  const [state, setState, supported] = usePageState(tab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!settings) return null;
  const host = hostOf(tab?.url);
  const active = state && state.status !== PAGE_STATUS.IDLE;
  const services = settings.services.filter((service) => service.enabled && isServiceConfigured(service));
  const rule = siteRule(host, settings);

  const run = async (type, extra = {}) => {
    if (!tab?.id) return;
    setBusy(true);
    setError("");
    const response = await send({ type, tabId: tab.id, ...extra });
    setBusy(false);
    if (response?.ok) {
      if (response.state) setState(response.state);
    } else {
      setError(response?.error?.message || "页面没有响应，请刷新后重试");
    }
  };

  const swap = () => {
    if (settings.sourceLang === "auto") return;
    update({ sourceLang: settings.targetLang, targetLang: settings.sourceLang });
  };

  return (
    <div class="popup">
      <header class="head">
        <Logo size={20} />
        <b>译语</b>
        <span class="grow" />
        <button type="button" class="icon-btn" title="设置" aria-label="设置" onClick={() => chrome.runtime.openOptionsPage()}>{Icon.gear}</button>
      </header>

      <main class="body">
        {supported ? (
          <button type="button" class={`main-action ${active ? "secondary" : "primary"}`} disabled={busy} onClick={() => run(MSG.TOGGLE)}>
            {active ? "显示原文" : "翻译此页"}
            {!active && <kbd>Alt A</kbd>}
          </button>
        ) : (
          <div class="unsupported">浏览器不允许扩展在此页面运行。</div>
        )}
        <StatusLine state={state} error={error} onRetry={() => run(MSG.RETRY)} />

        <div class="langs">
          <select class="select" aria-label="源语言" value={settings.sourceLang} onChange={(e) => update({ sourceLang: e.currentTarget.value })}>
            <option value="auto">自动检测</option>
            {LANGUAGES.map((lang) => <option value={lang.code}>{lang.name}</option>)}
          </select>
          <button type="button" class="icon-btn" title="交换语言" aria-label="交换语言" disabled={settings.sourceLang === "auto"} onClick={swap}>{Icon.swap}</button>
          <select class="select" aria-label="目标语言" value={settings.targetLang} onChange={(e) => update({ targetLang: e.currentTarget.value })}>
            {LANGUAGES.map((lang) => <option value={lang.code}>{lang.name}</option>)}
          </select>
        </div>

        <label class="engine">
          <span class={`dot ${state?.fallback ? "warn" : "ok"}`} />
          <select class="select" aria-label="翻译服务" value={settings.activeService} onChange={(e) => update({ activeService: e.currentTarget.value })}>
            {services.map((service) => (
              <option value={service.id}>{service.name}{SERVICE_TYPES[service.type].free ? "（免费）" : ""}</option>
            ))}
          </select>
        </label>

        <div class="row">
          <span>显示</span>
          <Segmented
            label="显示方式"
            value={state?.mode && active ? state.mode : settings.displayMode}
            options={[["bilingual", "双语对照"], ["translation", "仅译文"]]}
            onChange={(mode) => (active ? run(MSG.SET_MODE, { mode }) : update({ displayMode: mode }))}
          />
        </div>

        {host && (
          <div class="row">
            <span class="host" title={host}>{host}</span>
            <Segmented
              label="本站规则"
              value={rule}
              options={[["default", "默认"], ["always", "总是翻译"], ["never", "从不"]]}
              onChange={(next) => update((current) => withSiteRule(current, host, next))}
            />
          </div>
        )}
      </main>

      <footer class="foot">
        <span>Alt+S 切换显示 · 选中文字即可翻译</span>
        <span>v{version}</span>
      </footer>
    </div>
  );
}

ensureFreshBackground().then(() => render(<App />, document.getElementById("app")));
