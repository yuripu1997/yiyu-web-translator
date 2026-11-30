/** 注入页面（以及开放的 Shadow DOM）的译文样式。只作用于 yy-t 和被隐藏的原文。 */
export const PAGE_CSS = `
yy-t {
  display: inline;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: var(--yy-color, inherit);
  text-align: inherit;
  white-space: normal;
  overflow-wrap: break-word;
  text-wrap: pretty;
}
yy-t[data-d="block"] { display: block; margin-block: 0.25em 0.1em; }
yy-t[data-d="inline"] { margin-inline-start: 0.4em; }
html[data-yy-mode="translation"] yy-t { margin: 0; }
html[data-yy-mode="translation"] [data-yy-hide] { display: none !important; }

yy-t[data-state="loading"] { color: transparent; }
yy-t[data-state="loading"]::after {
  content: "";
  display: inline-block;
  width: 0.7em;
  height: 0.7em;
  margin-inline-start: 0.1em;
  vertical-align: -0.05em;
  border: 1.5px solid color-mix(in srgb, currentColor 30%, transparent);
  border-top-color: var(--yy-accent, #3355ff);
  border-radius: 50%;
  animation: yy-spin 0.8s linear infinite;
  color: initial;
}
yy-t[data-d="inline"][data-state="loading"]::after { width: 0.55em; height: 0.55em; }
@keyframes yy-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { yy-t[data-state="loading"]::after { animation-duration: 2.4s; } }

yy-t[data-state="error"] { color: inherit; }
yy-t .yy-retry {
  all: unset;
  display: inline-flex;
  align-items: center;
  gap: 0.25em;
  padding: 0 0.45em;
  border-radius: 4px;
  font: 12px/1.7 system-ui, -apple-system, sans-serif;
  color: #b42318;
  background: color-mix(in srgb, #b42318 9%, transparent);
  cursor: pointer;
}
yy-t .yy-retry:hover { background: color-mix(in srgb, #b42318 15%, transparent); }
yy-t .yy-retry:focus-visible { outline: 2px solid #b42318; outline-offset: 1px; }

html[data-yy-theme="underline"] yy-t:not([data-state]) {
  text-decoration: underline 1.5px color-mix(in srgb, var(--yy-accent, #3355ff) 55%, transparent);
  text-underline-offset: 0.28em;
}
html[data-yy-theme="dashed"] yy-t:not([data-state]) {
  text-decoration: underline dashed 1px color-mix(in srgb, currentColor 45%, transparent);
  text-underline-offset: 0.28em;
}
html[data-yy-theme="highlight"] yy-t:not([data-state]) {
  background: color-mix(in srgb, #ffd43b 32%, transparent);
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  border-radius: 2px;
}
html[data-yy-theme="weak"] yy-t:not([data-state]) { opacity: 0.68; }
html[data-yy-theme="quote"] yy-t[data-d="block"]:not([data-state]) {
  padding-inline-start: 0.7em;
  border-inline-start: 2px solid color-mix(in srgb, var(--yy-accent, #3355ff) 60%, transparent);
}
html[data-yy-theme="mask"] yy-t:not([data-state]) { filter: blur(5px); transition: filter 0.15s; }
html[data-yy-theme="mask"] yy-t:not([data-state]):hover { filter: none; }
`;

// Shadow DOM 里的选择器看不到 <html>，改用 :host-context()。
const SHADOW_CSS = PAGE_CSS.replace(/html(\[[^\]]+\])/g, ":host-context(html$1)");

export function injectPageStyle(root) {
  const doc = root.ownerDocument || root;
  if (root.nodeType === 11) {
    if (root.__yyStyled) return;
    root.__yyStyled = true;
    try {
      const sheet = new doc.defaultView.CSSStyleSheet();
      sheet.replaceSync(SHADOW_CSS);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    } catch {
      const style = doc.createElement("style");
      style.textContent = SHADOW_CSS;
      root.appendChild(style);
    }
    return;
  }
  if (doc.getElementById("yy-page-style")) return;
  const style = doc.createElement("style");
  style.id = "yy-page-style";
  style.textContent = PAGE_CSS;
  (doc.head || doc.documentElement).appendChild(style);
}
