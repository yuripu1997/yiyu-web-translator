import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { LANGUAGES } from "../shared/languages.js";
import { MSG } from "../shared/messages.js";
import {
  DEFAULT_SETTINGS,
  isServiceConfigured,
  SERVICE_DEFAULTS,
  SERVICE_TYPES,
  THEMES,
} from "../shared/settings.js";
import { ensureFreshBackground, Icon, Logo, Segmented, send, useSettings } from "../ui/shared.jsx";

const SECTIONS = [
  ["general", "常规"],
  ["services", "翻译服务"],
  ["style", "译文样式"],
  ["shortcuts", "快捷操作"],
  ["sites", "站点规则"],
  ["advanced", "高级"],
  ["about", "关于"],
];

const SERVICE_INFO = {
  google: { desc: "无需配置，速度最快" },
  microsoft: { desc: "无需配置，Google 不可用时的备选" },
  alibaba: {
    desc: "每月 100 万字符免费额度",
    fields: [["accessKeyId", "AccessKey ID", "LTAI…"], ["accessKeySecret", "AccessKey Secret", "", true]],
    links: [["获取 AccessKey", "https://ram.console.aliyun.com/manage/ak"], ["开通机器翻译", "https://mt.console.aliyun.com/"]],
  },
  tencent: {
    desc: "每月 500 万字符免费额度",
    fields: [["secretId", "SecretId", "AKID…"], ["secretKey", "SecretKey", "", true], ["region", "地域", "ap-guangzhou"]],
    links: [["获取 API 密钥", "https://console.cloud.tencent.com/cam/capi"], ["开通 TMT", "https://console.cloud.tencent.com/tmt"]],
  },
  deepl: {
    desc: "Free 版每月 50 万字符",
    fields: [["apiKey", "API Key", "Free 版以 :fx 结尾", true]],
    links: [["申请 API Key", "https://www.deepl.com/pro-api"]],
  },
  azure: {
    desc: "每月 200 万字符免费额度",
    fields: [["apiKey", "Key", "", true], ["region", "区域", "例如 eastasia，全球资源留空"], ["endpoint", "接口地址", ""]],
    links: [["创建 Translator 资源", "https://portal.azure.com/#create/Microsoft.CognitiveServicesTextTranslation"]],
  },
  llm: {
    desc: "DeepSeek、通义千问、OpenAI 等兼容接口",
    fields: [["baseUrl", "接口地址", "https://api.deepseek.com/v1"], ["apiKey", "API Key", "", true], ["model", "模型", "deepseek-chat"]],
  },
};

const LLM_PRESETS = [
  ["DeepSeek", "https://api.deepseek.com/v1", "deepseek-chat"],
  ["通义千问", "https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-plus"],
  ["Kimi", "https://api.moonshot.cn/v1", "moonshot-v1-8k"],
  ["智谱", "https://open.bigmodel.cn/api/paas/v4", "glm-4-flash"],
  ["硅基流动", "https://api.siliconflow.cn/v1", "Qwen/Qwen2.5-7B-Instruct"],
  ["OpenAI", "https://api.openai.com/v1", "gpt-4o-mini"],
  ["Ollama（本机）", "http://localhost:11434/v1", "qwen2.5"],
];

const THEME_NAMES = {
  none: "无样式",
  underline: "下划线",
  dashed: "虚线",
  highlight: "高亮",
  weak: "淡化",
  quote: "引用线",
  mask: "模糊（悬停显示）",
};

function useHash() {
  const read = () => {
    const hash = location.hash.slice(1);
    return SECTIONS.some(([id]) => id === hash) ? hash : "general";
  };
  const [hash, setHash] = useState(read);
  useEffect(() => {
    const onChange = () => setHash(read());
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

function Row({ title, hint, children, stack }) {
  return (
    <div class={`set-row${stack ? " stack" : ""}`}>
      <div class="set-label">
        <div>{title}</div>
        {hint && <small>{hint}</small>}
      </div>
      <div class="set-control">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return <input type="checkbox" class="switch" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />;
}

function LanguageSelect({ value, onChange, auto, label }) {
  return (
    <select class="select" aria-label={label} value={value} onChange={(e) => onChange(e.currentTarget.value)}>
      {auto && <option value="auto">自动检测</option>}
      {LANGUAGES.map((lang) => <option value={lang.code}>{lang.name}</option>)}
    </select>
  );
}

// ---------- 常规 ----------

function General({ settings, update }) {
  return (
    <>
      <Row title="目标语言" hint="网页会被翻译成这种语言">
        <LanguageSelect label="目标语言" value={settings.targetLang} onChange={(targetLang) => update({ targetLang })} />
      </Row>
      <Row title="源语言" hint="通常保持自动检测">
        <LanguageSelect label="源语言" auto value={settings.sourceLang} onChange={(sourceLang) => update({ sourceLang })} />
      </Row>
      <Row title="显示方式">
        <Segmented label="显示方式" value={settings.displayMode} options={[["bilingual", "双语对照"], ["translation", "仅译文"]]} onChange={(displayMode) => update({ displayMode })} />
      </Row>
      <Row title="打开网页时自动翻译" hint="页面已是目标语言时不会翻译">
        <Toggle label="自动翻译" checked={settings.autoTranslate} onChange={(autoTranslate) => update({ autoTranslate })} />
      </Row>
      <Row title="翻译菜单、按钮等短文本" hint="关闭后只翻译正文段落和标题">
        <Toggle label="翻译短文本" checked={settings.translateShortText} onChange={(translateShortText) => update({ translateShortText })} />
      </Row>
      <Row title="显示悬浮按钮" hint="在页面右侧显示，可上下拖动">
        <Toggle label="悬浮按钮" checked={settings.floatingBall} onChange={(floatingBall) => update({ floatingBall })} />
      </Row>
    </>
  );
}

// ---------- 翻译服务 ----------

function ServiceCard({ service, active, settings, update, onDragStart, onDragOver, onDrop }) {
  const info = SERVICE_INFO[service.type];
  const free = SERVICE_TYPES[service.type].free;
  const configured = isServiceConfigured(service);
  const [open, setOpen] = useState(!free && !configured);
  const [test, setTest] = useState(null);
  const [models, setModels] = useState([]);

  const patchService = (patch) => update((current) => ({
    services: current.services.map((item) => (item.id === service.id ? { ...item, ...patch, config: { ...item.config, ...(patch.config || {}) } } : item)),
  }));

  const runTest = async () => {
    setTest({ state: "running" });
    const response = await send({ type: MSG.TEST_SERVICE, service });
    if (response?.ok) setTest({ state: "ok", text: response.result.text, ms: response.result.ms });
    else setTest({ state: "error", text: response?.error?.message || "连接失败" });
  };

  const remove = () => {
    if (!confirm(`删除“${service.name}”？`)) return;
    update((current) => ({
      services: current.services.filter((item) => item.id !== service.id),
      activeService: current.activeService === service.id ? "google" : current.activeService,
    }));
  };

  const fetchModels = async () => {
    const response = await send({ type: MSG.LIST_MODELS, baseUrl: service.config.baseUrl, apiKey: service.config.apiKey });
    if (response?.ok) setModels(response.models);
    else setTest({ state: "error", text: response?.error?.message || "无法获取模型列表" });
  };

  let pill = null;
  if (free) pill = <span class="pill free">免费</span>;
  else if (!configured) pill = <span class="pill">未配置</span>;
  else if (test?.state === "ok") pill = <span class="pill ok">可用 · {test.ms}ms</span>;
  else if (test?.state === "error") pill = <span class="pill err">不可用</span>;

  return (
    <div class={`svc${active ? " active" : ""}`} onDragOver={onDragOver} onDrop={onDrop}>
      <div class="svc-head">
        <input
          type="radio"
          name="active-service"
          class="radio"
          aria-label={`使用 ${service.name}`}
          checked={active}
          disabled={!configured}
          onChange={() => update({ activeService: service.id })}
        />
        <button type="button" class="svc-title" onClick={() => !free && setOpen(!open)} aria-expanded={free ? undefined : String(open)}>
          <span class="name">{service.name}</span>
          <span class="desc">{service.type === "llm" && service.config.model ? `大模型 · ${service.config.model}` : info.desc}</span>
        </button>
        {pill}
        {!free && <span class={`chev${open ? " open" : ""}`} aria-hidden="true">{Icon.chevron}</span>}
        <span class="drag" draggable="true" title="拖动调整回退顺序" onDragStart={onDragStart}>{Icon.drag}</span>
      </div>
      {open && !free && (
        <div class="svc-body">
          <Row title="名称">
            <input class="input" value={service.name} onChange={(e) => patchService({ name: e.currentTarget.value || SERVICE_TYPES[service.type].name })} />
          </Row>
          {service.type === "llm" && (
            <Row title="快速填写">
              <div class="chips">
                {LLM_PRESETS.map(([name, baseUrl, model]) => (
                  <button type="button" class="chip" onClick={() => patchService({ name, config: { baseUrl, model } })}>{name}</button>
                ))}
              </div>
            </Row>
          )}
          {info.fields.map(([key, label, placeholder, secret]) => (
            <Row title={label}>
              <SecretInput
                value={service.config[key] ?? ""}
                placeholder={placeholder}
                secret={secret}
                list={key === "model" && models.length ? `models-${service.id}` : undefined}
                onChange={(value) => patchService({ config: { [key]: value.trim() } })}
              />
              {key === "model" && (
                <>
                  <button type="button" class="btn" onClick={fetchModels}>获取模型</button>
                  <datalist id={`models-${service.id}`}>{models.map((model) => <option value={model} />)}</datalist>
                </>
              )}
            </Row>
          ))}
          {service.type === "llm" && (
            <details class="more">
              <summary>提示词与参数</summary>
              <Row title="温度" hint="越低越稳定">
                <input class="input narrow" type="number" min="0" max="2" step="0.1" value={service.config.temperature} onChange={(e) => patchService({ config: { temperature: e.currentTarget.value } })} />
              </Row>
              <Row title="系统提示词" hint="留空使用内置提示词，可用 {{to}} 表示目标语言" stack>
                <textarea class="input area" rows="5" value={service.config.prompt} onChange={(e) => patchService({ config: { prompt: e.currentTarget.value } })} />
              </Row>
            </details>
          )}
          <div class="svc-actions">
            <button type="button" class="btn primary" disabled={!configured || test?.state === "running"} onClick={runTest}>{test?.state === "running" ? "测试中…" : "测试"}</button>
            {test?.state === "ok" && <span class="test ok">✓ “Hello, world!…” → “{test.text.slice(0, 28)}”</span>}
            {test?.state === "error" && <span class="test err">{test.text}</span>}
            <span class="grow" />
            {info.links?.map(([text, href]) => <a class="ext-link" href={href} target="_blank" rel="noreferrer">{text}</a>)}
            <button type="button" class="btn ghost danger" onClick={remove}>删除</button>
          </div>
        </div>
      )}
    </div>
  );
}

function SecretInput({ value, onChange, placeholder, secret, list }) {
  const [shown, setShown] = useState(false);
  return (
    <span class="secret">
      <input
        class={`input${secret ? " mono" : ""}`}
        type={secret && !shown ? "password" : "text"}
        value={value}
        placeholder={placeholder}
        autocomplete="off"
        spellcheck={false}
        list={list}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
      {secret && <button type="button" class="btn ghost" onClick={() => setShown(!shown)}>{shown ? "隐藏" : "显示"}</button>}
    </span>
  );
}

function AddService({ update }) {
  const [open, setOpen] = useState(false);
  const add = (type) => {
    const id = `${type}-${crypto.randomUUID().slice(0, 6)}`;
    update((current) => ({
      services: [...current.services, { id, type, name: SERVICE_TYPES[type].name, enabled: true, config: { ...SERVICE_DEFAULTS[type] } }],
    }));
    setOpen(false);
  };
  return (
    <div class="add">
      <button type="button" class="btn ghost accent" aria-expanded={String(open)} onClick={() => setOpen(!open)}>＋ 添加服务</button>
      {open && (
        <div class="add-menu">
          {Object.entries(SERVICE_TYPES).filter(([, meta]) => !meta.free).map(([type, meta]) => (
            <button type="button" onClick={() => add(type)}>
              <b>{meta.name}</b>
              <small>{SERVICE_INFO[type].desc}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Services({ settings, update }) {
  const dragging = useRef(null);
  const move = (targetId) => {
    const from = dragging.current;
    dragging.current = null;
    if (!from || from === targetId) return;
    update((current) => {
      const list = [...current.services];
      const item = list.splice(list.findIndex((service) => service.id === from), 1)[0];
      list.splice(list.findIndex((service) => service.id === targetId), 0, item);
      return { services: list };
    });
  };
  return (
    <>
      <p class="sub">选择默认使用的服务。它不可用时，会按下面的顺序自动尝试其他已配置的服务（拖动右侧把手调整顺序）。</p>
      {settings.services.map((service) => (
        <ServiceCard
          key={service.id}
          service={service}
          active={settings.activeService === service.id}
          settings={settings}
          update={update}
          onDragStart={(event) => {
            dragging.current = service.id;
            event.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(event) => dragging.current && event.preventDefault()}
          onDrop={() => move(service.id)}
        />
      ))}
      <AddService update={update} />
      <Row title="服务不可用时自动切换" hint="只提示一次，不打断阅读">
        <Toggle label="自动切换" checked={settings.fallback} onChange={(fallback) => update({ fallback })} />
      </Row>
      <h4 class="group">网络代理</h4>
      <Proxy settings={settings} update={update} />
    </>
  );
}

// 只代理翻译服务的接口，不影响浏览网页
function Proxy({ settings, update }) {
  const proxy = settings.proxy || {};
  const [test, setTest] = useState(null);
  const patch = (value) => update({ proxy: { ...proxy, ...value } });
  const runTest = async () => {
    setTest({ state: "running" });
    const response = await send({ type: MSG.TEST_PROXY });
    if (response?.ok) setTest({ state: "ok", text: `经过代理成功（${response.hosts} 个翻译域名走代理）：${response.result.text} · ${response.result.ms}ms` });
    else setTest({ state: "error", text: response?.error?.message || "测试失败" });
  };
  return (
    <>
      <Row title="翻译接口走代理" hint="只代理翻译服务的请求，不影响浏览网页">
        <Toggle label="启用代理" checked={proxy.enabled} onChange={(enabled) => { patch({ enabled }); setTest(null); }} />
      </Row>
      {proxy.enabled && (
        <>
          <Row title="代理地址" hint="例如 127.0.0.1:7890、socks5://127.0.0.1:1080">
            <input
              class="input mono"
              value={proxy.address}
              placeholder="127.0.0.1:7890"
              spellcheck={false}
              onInput={(e) => patch({ address: e.currentTarget.value.trim() })}
            />
            <button type="button" class="btn" disabled={!proxy.address || test?.state === "running"} onClick={runTest}>{test?.state === "running" ? "测试中…" : "验证"}</button>
          </Row>
          {test?.state === "ok" && <div class="hint-line ok">{test.text}</div>}
          {test?.state === "error" && <div class="hint-line err">{test.text}</div>}
        </>
      )}
    </>
  );
}

// ---------- 译文样式 ----------

function Style({ settings, update }) {
  return (
    <div class="themes">
      <div class="theme-list" role="radiogroup" aria-label="译文样式">
        {THEMES.map((theme) => (
          <button type="button" role="radio" aria-checked={String(settings.theme === theme)} class="theme" onClick={() => update({ theme })}>
            {THEME_NAMES[theme]}
            {theme === "none" && <small>默认</small>}
          </button>
        ))}
        <label class="color">
          <span>译文颜色</span>
          <input type="color" value={settings.translationColor || "#3a3f46"} onInput={(e) => update({ translationColor: e.currentTarget.value })} />
          {settings.translationColor && <button type="button" class="btn ghost" onClick={() => update({ translationColor: "" })}>重置</button>}
        </label>
      </div>
      <div class="preview" data-theme={settings.theme} style={settings.translationColor ? { "--yy-color": settings.translationColor } : undefined}>
        <h4>Thinking in React</h4>
        <span class="t" data-d="block">React 哲学</span>
        <p>
          React can change how you think about the designs you look at and the apps you build. Start with a <a href="#">mockup</a> and run <code>npm start</code>.
          <span class="t" data-d="block">React 可以改变你对所看到的设计和所构建应用的思考方式。从<a href="#">原型图</a>开始，然后运行 <code>npm start</code>。</span>
        </p>
        <p class="nav">
          Docs<span class="t" data-d="inline">文档</span> · Blog<span class="t" data-d="inline">博客</span> · Community<span class="t" data-d="inline">社区</span>
        </p>
      </div>
    </div>
  );
}

// ---------- 快捷操作 ----------

function Shortcuts({ settings, update }) {
  return (
    <>
      <Row title="翻译此页 / 显示原文"><kbd>Alt</kbd> + <kbd>A</kbd></Row>
      <Row title="切换双语 / 仅译文"><kbd>Alt</kbd> + <kbd>S</kbd></Row>
      <Row title="修改快捷键" hint="由浏览器统一管理">
        <button type="button" class="btn" onClick={() => chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}>打开快捷键设置</button>
      </Row>
      <h4 class="group">划词与悬停</h4>
      <Row title="选中文字后显示翻译按钮">
        <Toggle label="划词翻译" checked={settings.selectionTranslate} onChange={(selectionTranslate) => update({ selectionTranslate })} />
      </Row>
      <Row title="悬停翻译段落" hint="鼠标停在段落上，按一下修饰键">
        <span class="inline">
          <select class="select" value={settings.hoverModifier} disabled={!settings.hoverTranslate} onChange={(e) => update({ hoverModifier: e.currentTarget.value })}>
            <option value="Shift">Shift</option>
            <option value="Alt">Alt / Option</option>
            <option value="Control">Ctrl</option>
          </select>
          <Toggle label="悬停翻译" checked={settings.hoverTranslate} onChange={(hoverTranslate) => update({ hoverTranslate })} />
        </span>
      </Row>
      <h4 class="group">输入框</h4>
      <Row title="连按三次空格翻译输入框" hint="可在开头写 /ja、/en 等指定语言">
        <Toggle label="输入框翻译" checked={settings.inputTranslate} onChange={(inputTranslate) => update({ inputTranslate })} />
      </Row>
      <Row title="输入框翻译成">
        <LanguageSelect label="输入框目标语言" value={settings.inputTarget} onChange={(inputTarget) => update({ inputTarget })} />
      </Row>
    </>
  );
}

// ---------- 站点规则 ----------

function DomainList({ value, onChange, placeholder }) {
  const [text, setText] = useState(value.join("\n"));
  useEffect(() => setText(value.join("\n")), [value.join("\n")]);
  return (
    <textarea
      class="input area mono"
      rows="6"
      spellcheck={false}
      placeholder={placeholder}
      value={text}
      onInput={(e) => setText(e.currentTarget.value)}
      onBlur={() => onChange(text.split(/[\s,;]+/).map((item) => item.trim()).filter(Boolean))}
    />
  );
}

function Sites({ settings, update }) {
  return (
    <>
      <p class="sub">每行一个域名，包含其子域名。也可以在工具栏弹窗里直接设置当前网站。</p>
      <Row title="总是翻译" stack>
        <DomainList value={settings.alwaysTranslate} placeholder={"example.com\nnews.ycombinator.com"} onChange={(alwaysTranslate) => update({ alwaysTranslate })} />
      </Row>
      <Row title="从不翻译" stack>
        <DomainList value={settings.neverTranslate} placeholder="mail.google.com" onChange={(neverTranslate) => update({ neverTranslate })} />
      </Row>
    </>
  );
}

// ---------- 高级 ----------

function Advanced({ settings, update }) {
  const [cache, setCache] = useState(null);
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    send({ type: MSG.CACHE_INFO }).then((response) => setCache(response?.count ?? 0));
    send({ type: MSG.GET_USAGE }).then((response) => setUsage(response?.usage));
  }, []);
  const tokens = usage ? Object.entries(usage.services) : [];
  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "yiyu-settings.json";
    link.click();
  };
  const importSettings = (event) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      try {
        update(JSON.parse(text));
      } catch {
        alert("文件格式不正确");
      }
    });
  };
  return (
    <>
      <Row title="缓存译文" hint={`已缓存 ${cache ?? "…"} 段。相同内容再次出现时立即显示，不重复请求`}>
        <span class="inline">
          <button type="button" class="btn" onClick={async () => { await send({ type: MSG.CLEAR_CACHE }); setCache(0); }}>清空</button>
          <Toggle label="缓存译文" checked={settings.cache} onChange={(value) => update({ cache: value })} />
        </span>
      </Row>
      {tokens.length > 0 && (
        <Row title="本月大模型用量">
          <span class="usage">
            {tokens.map(([id, item]) => (
              <span>{settings.services.find((service) => service.id === id)?.name || id}：{(item.promptTokens + item.completionTokens).toLocaleString()} tokens</span>
            ))}
          </span>
        </Row>
      )}
      <Row title="备份设置" hint="包含已填写的密钥，请妥善保管">
        <span class="inline">
          <button type="button" class="btn" onClick={exportSettings}>导出</button>
          <label class="btn">导入<input type="file" accept="application/json" hidden onChange={importSettings} /></label>
        </span>
      </Row>
      <Row title="调试日志" hint="在网页控制台输出段落识别和请求信息">
        <Toggle label="调试日志" checked={settings.debug} onChange={(debug) => update({ debug })} />
      </Row>
      <Row title="恢复默认设置" hint="已添加的服务会保留">
        <button
          type="button"
          class="btn danger"
          onClick={() => confirm("恢复默认设置？") && update((current) => ({ ...DEFAULT_SETTINGS, services: current.services, activeService: current.activeService }))}
        >
          恢复默认
        </button>
      </Row>
    </>
  );
}

// ---------- 关于 ----------

function About() {
  const { version } = chrome.runtime.getManifest();
  return (
    <div class="about">
      <div class="about-head">
        <Logo size={40} />
        <div>
          <b>译语</b>
          <div class="muted">版本 {version}</div>
        </div>
      </div>
      <p>网页双语对照翻译，保留原网页排版。</p>
      <h4 class="group">隐私</h4>
      <p class="muted">译语没有服务器。网页文字只发送给你选择的翻译服务；密钥只保存在本机浏览器里。</p>
      <h4 class="group">链接</h4>
      <p>
        <a href="https://github.com/GOBUT/yiyu-web-translator" target="_blank" rel="noreferrer">源代码</a>
        {" · "}
        <a href="https://github.com/GOBUT/yiyu-web-translator/issues" target="_blank" rel="noreferrer">反馈问题</a>
        {" · "}
        <a href="https://github.com/GOBUT/yiyu-web-translator/releases" target="_blank" rel="noreferrer">更新记录</a>
      </p>
    </div>
  );
}

const VIEWS = { general: General, services: Services, style: Style, shortcuts: Shortcuts, sites: Sites, advanced: Advanced, about: About };

function App() {
  const [settings, update] = useSettings();
  const section = useHash();
  const [saved, setSaved] = useState(false);
  const timer = useRef(0);
  if (!settings) return null;
  const View = VIEWS[section];
  const save = async (patch) => {
    const next = await update(patch);
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 1200);
    return next;
  };
  return (
    <div class="shell">
      <nav class="side" aria-label="设置分组">
        <div class="brand"><Logo size={22} />译语</div>
        {SECTIONS.map(([id, name]) => (
          <a href={`#${id}`} aria-current={section === id ? "page" : undefined}>{name}</a>
        ))}
      </nav>
      <main class="main">
        <header class="main-head">
          <h1>{SECTIONS.find(([id]) => id === section)[1]}</h1>
          <span class={`saved${saved ? " show" : ""}`} role="status">{saved ? "已保存" : ""}</span>
        </header>
        <View settings={settings} update={save} />
      </main>
    </div>
  );
}

ensureFreshBackground().then(() => render(<App />, document.getElementById("app")));
