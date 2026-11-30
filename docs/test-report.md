# 译语 0.3.0 测试报告

完整版（带截图）：运行 `node scripts/e2e-sites.mjs` 后看 `test-results/e2e/`。

- 测试日期：2026-11-29
- 浏览器：Chrome for Testing 149（macOS x64，无头模式）

## 单元测试

`npm test`：6 个文件，46 个用例，全部通过。覆盖以下几类：

- 各翻译引擎：请求格式和错误分类
- 翻译调度：去重、缓存、限流重试、引擎回退、取消
- 段落识别
- 译文构建：包括 XSS 防护
- 动态页面：重新渲染后能补回译文
- 仅译文模式
- 从 0.1.x 的设置迁移

## 真实网站（Google / 微软免费引擎）

| 站点 | Google 段数 / 失败 / 首屏 | 微软段数 / 失败 / 首屏 | 恢复原文 |
|---|---|---|---|
| Wikipedia（英） | 122 / 0 / 0.7s | 133 / 0 / 5.3s | ✓ |
| arXiv | 59 / 0 / 0.4s | 60 / 0 / 6.7s | ✓ |
| MDN | 116 / 0 / 0.4s | 130 / 0 / 6.0s | ✓ |
| React 文档 | 97 / 0 / 0.4s | 101 / 0 / 3.6s | ✓ |
| GitHub 仓库 | 217 / 0 / 0.3s | 221 / 0 / 3.7s | ✓ |
| GitHub Issue | 189 / 0 / 0.6s | 196 / 0 / 3.0s | ✓ |
| BBC News | 175 / 0 / 0.3s | 175 / 0 / 3.0s | ✓ |
| Hacker News | 65 / 0 / 0.6s | 65 / 0 / 8.8s | ✓ |
| HN 评论页 | 212 / 0 / 0.4s | 151 / 0 / 5.0s | ✓ |
| Bugcrowd engagement | 169 / 0 / 0.4s | 173 / 0 / 4.6s | ✓ |
| NHK（日→中） | 119 / 0 / 0.7s | 119 / 1 / 4.7s | ✓ |
| Wikipedia（中，同语言） | 跳过 | 跳过（英文参考文献译出 9 段） | ✓ |
| HackerOne | 页面在无头浏览器里报错，无法测试 | | |
| Medium | 被 Cloudflare 验证拦截，无法测试 | | |

覆盖率指已经滚动到的区域里，长度超过 24 字的外文段落有多少被翻译了。有这类段落的页面，覆盖率都在 96% 到 100% 之间。

## 交互

`node scripts/e2e-interactions.mjs`：以下 8 项全部通过。

- 悬浮球：点击翻译、再点恢复
- Alt+S 切换仅译文
- 划词翻译：按钮和卡片
- Shift 悬停翻译
- 输入框：连按三次空格（textarea 和 contenteditable）
- 输入框：`/ja` 语言命令

## 尚未覆盖

- 阿里云真实调用：在 `.env` 里填好 `ALIBABA_AK_ID` 和 `ALIBABA_AK_SECRET`，然后运行 `node scripts/e2e-sites.mjs --engines alibaba`。
- Edge、Firefox 没有逐一测试。
