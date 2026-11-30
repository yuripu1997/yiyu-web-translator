/**
 * 只代理翻译服务的请求：用 chrome.proxy + PAC 脚本匹配翻译接口的域名，
 * 网页浏览和普通流量不受影响。
 */

// 内置翻译服务的固定域名（腾讯、DeepL、Google、微软、阿里云、Azure 默认端点）
const STATIC_HOSTS = [
  "translate-pa.googleapis.com",
  "www.bing.com",
  "mt.cn-hangzhou.aliyuncs.com",
  "mt.aliyuncs.com",
  "tmt.tencentcloudapi.com",
  "api-free.deepl.com",
  "api.deepl.com",
  "api.cognitive.microsofttranslator.com",
];

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** 需要走代理的域名：内置服务 + 用户自定义的端点（阿里云/Azure 端点、大模型地址）。 */
export function proxyHosts(settings) {
  const hosts = new Set(STATIC_HOSTS);
  for (const service of settings.services || []) {
    for (const key of ["endpoint", "baseUrl"]) {
      const host = hostOf(service.config?.[key]);
      if (host) hosts.add(host);
    }
  }
  return [...hosts];
}

/**
 * 代理地址 → PAC 返回串。
 * 支持：host:port（HTTP 代理）、http://、https://、socks5://、socks4://。
 * @returns {string|null}
 */
export function parseProxyAddress(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;
  const match = raw.match(/^(?:(https?|socks4|socks5|socks):\/\/)?([^/\s:]+):(\d+)$/i);
  if (!match) return null;
  const scheme = (match[1] || "http").toLowerCase();
  const host = match[2];
  const port = match[3];
  if (Number(port) < 1 || Number(port) > 65535) return null;
  const type = { http: "PROXY", https: "HTTPS", socks5: "SOCKS5", socks: "SOCKS", socks4: "SOCKS4" }[scheme];
  return `${type} ${host}:${port}`;
}

function pacData(hosts, spec) {
  return `function FindProxyForURL(url, host) {
  var hosts = ${JSON.stringify(hosts)};
  for (var i = 0; i < hosts.length; i += 1) {
    var h = hosts[i];
    if (host === h || dnsDomainIs(host, "." + h)) return ${JSON.stringify(spec)};
  }
  return "DIRECT";
}`;
}

export function proxySupported() {
  return Boolean(chrome?.proxy?.settings);
}

/** 应用当前代理设置。返回 { ok, mode, host?, error? }。 */
export async function applyProxy(settings) {
  if (!proxySupported()) return { ok: false, mode: "unsupported", error: "此浏览器不支持扩展代理设置" };
  const config = settings.proxy || {};
  try {
    if (!config.enabled || !parseProxyAddress(config.address)) {
      await chrome.proxy.settings.clear({ scope: "regular" });
      return { ok: true, mode: "off" };
    }
    const hosts = proxyHosts(settings);
    const data = pacData(hosts, parseProxyAddress(config.address));
    await chrome.proxy.settings.set({ value: { mode: "pac_script", pacScript: { data } }, scope: "regular" });
    return { ok: true, mode: "pac", hosts: hosts.length };
  } catch (error) {
    return { ok: false, mode: "error", error: error?.message || "代理设置失败" };
  }
}
