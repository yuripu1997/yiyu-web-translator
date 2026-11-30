<div align="center">

<img src="assets/brand/icon-512.png" width="80" alt="" />

# 译语

网页双语对照翻译。译文就排在原文下面，网页原有的排版、链接和代码保持不动。

[English](README.en.md) · **简体中文**

</div>

## 特点

- **装好就能用**：内置 Google 翻译和微软翻译，不用注册，也不用填 Key。
- **先翻译眼前的内容**：可视区内的段落先翻，往下滚动时接着翻后面的。长页面不用等整页翻完。
- **保留段内格式**：链接、加粗、行内代码在译文里照样保留，译文里的链接也能点。
- **跳过不该翻的部分**：代码块、公式、标了 `translate="no"` 的内容、只给读屏软件看的文字，都不翻译。已经是目标语言的段落也会跳过。
- **适应动态页面**：React、Vue 这类页面重新渲染，或者滚动加载出新内容，译文会自动补上，不会重复请求。
- **失败自动处理**：遇到限流会自动退避重试。当前服务不可用时，自动切换到下一个服务。个别段落实在翻不了，就在那一段旁边显示「重试」。
- **翻译接口可走代理**：设置页里开启「翻译接口走代理」，只把翻译服务的请求送到你的本地或远程代理，网页浏览不受影响。
- **其他功能**：划词翻译、悬停翻译（按住修饰键）、输入框翻译（连按三次空格）、右键菜单、快捷键、7 种译文样式、站点规则、深色模式。

## 翻译服务

| 服务 | 配置 | 说明 |
|---|---|---|
| Google 翻译 | 无需配置 | 默认服务，速度最快 |
| 微软翻译 | 无需配置 | Google 不可用时的备选 |
| 阿里云机器翻译 | AccessKey | 每月 100 万字符免费额度 |
| 腾讯云机器翻译 | SecretId / SecretKey | 每月 500 万字符免费额度 |
| DeepL | API Key | Free 版每月 50 万字符 |
| Azure Translator | Key | 每月 200 万字符免费额度 |
| 大模型 | 接口地址、API Key、模型 | 兼容 OpenAI 接口的服务都能用，比如 DeepSeek、通义千问、Kimi、智谱、硅基流动，或本机的 Ollama |

> 两个免费服务调用的是 Google 和微软网页版翻译用的公开接口，不是官方提供的 API，用量很大时可能被限流。对稳定性要求高的话，建议再配置一个付费服务作为备用。

## 网络代理

在 设置页 → 翻译服务 → 网络代理 里开启「翻译接口走代理」，填入代理地址（例如 `127.0.0.1:7890`、`socks5://127.0.0.1:1080`）。**只代理翻译服务的请求**（Google、微软、阿里云、腾讯云、DeepL、Azure，以及你自定义的端点和大模型地址），浏览网页不受影响，点「验证」可以测试链路。

## 快捷键

| 操作 | 快捷键 |
|---|---|
| 翻译此页 / 显示原文 | `Alt` + `A` |
| 切换双语对照 / 仅译文 | `Alt` + `S` |
| 悬停翻译段落 | 鼠标停在段落上，按一下 `Shift`（修饰键可在设置里改） |
| 翻译输入框 | 在输入框里连按三次空格；在开头写 `/ja`、`/en` 等可以指定目标语言 |

## 安装

1. 到 [Releases](https://github.com/GOBUT/yiyu-web-translator/releases) 下载 `yiyu-chromium-vX.Y.Z.zip`，解压。
2. 打开 `chrome://extensions`（Edge 是 `edge://extensions`），在右上角打开「开发者模式」。
3. 点「加载已解压的扩展程序」，选择刚才解压出来的目录。

从 0.1.x 升级时，原来的阿里云、腾讯云、DeepL、Azure 和大模型连接都会自动迁移过来。MyMemory 和 LibreTranslate 已经移除。

## 开发

```bash
npm install
npm run build              # 构建到 dist/
npm run dev                # 监听文件变化，自动重新构建
npm test                   # 单元测试（vitest + jsdom）
npm run test:e2e           # 在真实网站上测试，需要 Chrome for Testing
npm run test:interactions  # 测试划词、悬停、输入框、悬浮球等交互
npm run package            # 打包 Chromium / Firefox 版本
```

真实网站测试用的是 Playwright 自带的 Chromium，也可以用 `CHROME_BIN` 指定浏览器路径。要测阿里云的话，在项目根目录的 `.env` 里写上 `ALIBABA_AK_ID` 和 `ALIBABA_AK_SECRET`（这个文件不会提交到仓库），然后运行 `node scripts/e2e-sites.mjs --engines alibaba`。

```
src/
  background/   后台：翻译调度（批量、并发、重试、回退）、缓存、各翻译引擎
  content/      页面：段落识别、译文渲染、动态内容跟踪、页面里的浮层界面
  popup/        工具栏弹窗（Preact）
  options/      设置页（Preact）
  shared/       设置结构与迁移、语言表、标记格式
```

## 隐私

译语没有自己的服务器。网页上的文字只会发给你选择的翻译服务。密钥只保存在本机浏览器里（`chrome.storage.local`），译文缓存在 IndexedDB。

## License

[MIT](LICENSE)
