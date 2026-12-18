<div align="center">

<img src="assets/brand/icon-512.png" width="80" alt="" />

# Yiyu (译语)

Bilingual web page translation. Each translation sits right below the original text, and the page's own layout, links and code stay intact.

**English** · [简体中文](README.md)

</div>

## Highlights

- **Works out of the box**: Google Translate and Microsoft Translator are built in, with no sign-up and no API key.
- **Translates what you're reading first**: paragraphs in view are translated first, and the rest follows as you scroll.
- **Keeps inline formatting**: links, bold text and inline code survive translation, and links in the translation still work.
- **Skips what shouldn't be translated**: code blocks, math, `translate="no"` content, screen-reader-only text, and text already in the target language.
- **Handles dynamic pages**: when a React or Vue page re-renders, or new content loads as you scroll, translations come back from cache without being requested again.
- **Handles failures on its own**: it backs off and retries when throttled and falls back to your next configured service. Only a paragraph that still fails gets a "retry" button.
- **Also includes**: selection translation, hover translation (with a modifier key), input box translation (press space three times), context menu, keyboard shortcuts, 7 translation styles, per-site rules and dark mode.

## Services

Google and Microsoft (free, no setup), plus Alibaba Cloud MT, Tencent Cloud TMT, DeepL, Azure Translator and any OpenAI-compatible LLM endpoint (DeepSeek, Qwen, Kimi, GLM, SiliconFlow, OpenAI, local Ollama).

> The two free services call the public endpoints that Google's and Microsoft's own web translators use. They are not official APIs and may be throttled under heavy use, so add a paid service as a fallback if you need reliability.

## Shortcuts

`Alt+A` translates the page or restores the original, and `Alt+S` switches between bilingual and translation-only. Hover a paragraph and tap `Shift` to translate just that paragraph. In an input box, press space three times to translate what you typed; start with `/ja`, `/en`, etc. to choose the target language.

## Development

```bash
npm install
npm run build              # build to dist/
npm test                   # unit tests (vitest + jsdom)
npm run test:e2e           # real-site end-to-end tests (Chrome for Testing)
npm run test:interactions  # selection, hover, input box and floating button
npm run package            # Chromium / Firefox packages
```

## Privacy

Yiyu has no server of its own. Page text is sent only to the translation service you choose. API keys stay in `chrome.storage.local` on your machine, and cached translations are stored in IndexedDB.

## License & Community

Author: yuripu
License: [MIT License](LICENSE)
Community: thanks to [LINUX DO](https://linux.do) for an open and friendly tech community.
