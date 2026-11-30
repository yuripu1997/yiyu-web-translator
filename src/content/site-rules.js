/**
 * 站点适配：只放通用规则处理不好的少数情况。exclude 是额外跳过的选择器。
 */
const RULES = [
  {
    host: /(^|\.)github\.com$/,
    exclude: [
      ".blob-code", ".react-code-lines", ".react-blob-print-hide", "[data-testid='breadcrumbs-filename']",
      ".commit-ref", ".sha", "relative-time", ".diff-table", ".highlight", ".js-file-line-container",
      "[data-component='TreeView']", ".react-directory-filename-column", ".Counter", ".AppHeader-context-full",
    ],
  },
  { host: /(^|\.)wikipedia\.org$/, exclude: [".mw-editsection", ".reference", ".mw-cite-backlink", "#p-lang", ".mw-jump-link", ".catlinks", ".interlanguage-link"] },
  { host: /(^|\.)(stackoverflow|stackexchange|superuser|serverfault)\.com$/, exclude: [".js-vote-count", ".s-user-card--link", ".comment-date", ".post-tag"] },
  { host: /(^|\.)(x|twitter)\.com$/, exclude: ["[data-testid='User-Name']", "[data-testid='app-text-transition-container']", "time"] },
  { host: /(^|\.)youtube\.com$/, exclude: ["ytd-thumbnail", "#channel-name", ".ytp-chrome-bottom", "yt-formatted-string#owner-sub-count"] },
  { host: /(^|\.)reddit\.com$/, exclude: ["faceplate-number", "faceplate-timeago", "shreddit-post-flair"] },
  { host: /(^|\.)news\.ycombinator\.com$/, exclude: [".hnuser", ".age", ".score", ".subline > a:last-child", ".navs"] },
  { host: /(^|\.)developer\.mozilla\.org$/, exclude: [".code-example", ".bc-table", ".breadcrumbs-container"] },
];

const COMMON_EXCLUDE = [
  "[translate='no']", ".notranslate", "[contenteditable='']", "[contenteditable='true']", "[contenteditable='plaintext-only']",
  "[aria-hidden='true']", "[role='switch']", "[role='checkbox']", "[role='slider']",
  "[role='textbox']", "[role='searchbox']", "[role='combobox']", "[role='spinbutton']", "[role='img']",
  ".katex", ".MathJax", "mjx-container", ".hljs", ".prism-code", ".cm-editor", ".monaco-editor", ".CodeMirror",
  // 代码高亮：class="language-js"、class="foo language-py"（不能用 *=，会误伤 vector-feature-language-in-header）
  "[class^='language-']", "[class*=' language-']", "[class^='lang-']", "[class*=' lang-']", "[data-yy-skip]",
];

export function excludeSelector(hostname = "") {
  const extra = RULES.filter((rule) => rule.host.test(hostname)).flatMap((rule) => rule.exclude);
  return [...COMMON_EXCLUDE, ...extra].join(",");
}
