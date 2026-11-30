/**
 * 页面内的浮层 UI，全部在一个封闭的 Shadow DOM 里，不受网页样式影响、也不影响网页。
 */
const UI_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646;
  font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--ink); -webkit-font-smoothing: antialiased;
  --ink: #1f2329; --muted: #646a73; --line: #e4e6eb; --surface: #fff; --accent: #3355ff; --accent-ink: #fff;
  --shadow: 0 6px 24px rgb(15 20 30 / 14%), 0 1px 3px rgb(15 20 30 / 8%);
}
@media (prefers-color-scheme: dark) {
  .layer { --ink: #e8eaed; --muted: #9aa0a6; --line: #3c4043; --surface: #26282c; --accent: #7c9cff; --accent-ink: #101420;
    --shadow: 0 6px 24px rgb(0 0 0 / 45%), 0 1px 3px rgb(0 0 0 / 30%); }
}
button { font: inherit; color: inherit; }

/* 悬浮球 */
.ball { position: fixed; right: 0; pointer-events: auto; display: flex; align-items: center; gap: 2px;
  padding: 4px 4px 4px 6px; border: 1px solid var(--line); border-right: 0; border-radius: 18px 0 0 18px;
  background: var(--surface); box-shadow: var(--shadow); transform: translateX(10px); opacity: 0.86;
  transition: transform 0.16s ease, opacity 0.16s ease; user-select: none; touch-action: none; }
.ball:hover, .ball.dragging, .ball[data-state="translating"] { transform: none; opacity: 1; }
.ball-main { all: unset; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; cursor: pointer;
  background: var(--accent); color: var(--accent-ink); }
.ball-main svg { width: 17px; height: 17px; }
.ball[data-state="done"] .ball-main { background: var(--surface); color: var(--accent); box-shadow: inset 0 0 0 1.5px var(--accent); }
.ball[data-state="translating"] .ball-main::after { content: ""; position: absolute; width: 32px; height: 32px; border-radius: 50%;
  border: 2px solid transparent; border-top-color: var(--accent); animation: spin 0.9s linear infinite; }
.ball-main:focus-visible, .ball-more:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ball-more { all: unset; width: 18px; height: 28px; display: grid; place-items: center; cursor: pointer; color: var(--muted); border-radius: 6px; }
.ball-more:hover { color: var(--ink); background: color-mix(in srgb, var(--ink) 6%, transparent); }
.menu { position: fixed; right: 12px; pointer-events: auto; min-width: 176px; padding: 4px; border: 1px solid var(--line);
  border-radius: 10px; background: var(--surface); box-shadow: var(--shadow); }
.menu button { all: unset; display: flex; align-items: center; justify-content: space-between; gap: 16px; width: 100%; padding: 6px 10px;
  border-radius: 6px; cursor: pointer; white-space: nowrap; }
.menu button:hover, .menu button:focus-visible { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.menu .hint { color: var(--muted); font-size: 12px; }
.menu hr { border: 0; border-top: 1px solid var(--line); margin: 4px 2px; }
@keyframes spin { to { transform: rotate(1turn); } }

/* 提示条 */
.toast { position: fixed; left: 50%; bottom: 24px; transform: translate(-50%, 8px); opacity: 0; pointer-events: auto;
  display: flex; align-items: center; gap: 12px; max-width: min(520px, calc(100vw - 32px)); padding: 9px 10px 9px 14px;
  border: 1px solid var(--line); border-radius: 10px; background: var(--surface); box-shadow: var(--shadow);
  transition: opacity 0.16s ease, transform 0.16s ease; }
.toast.show { opacity: 1; transform: translate(-50%, 0); }
.toast .msg { flex: 1; }
.toast .action { all: unset; padding: 3px 8px; border-radius: 6px; color: var(--accent); font-weight: 500; cursor: pointer; white-space: nowrap; }
.toast .action:hover { background: color-mix(in srgb, var(--accent) 10%, transparent); }
.toast .close { all: unset; width: 22px; height: 22px; display: grid; place-items: center; border-radius: 6px; color: var(--muted); cursor: pointer; }
.toast .close:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }

/* 划词 / 悬停卡片 */
.chip { position: fixed; pointer-events: auto; width: 26px; height: 26px; border: 1px solid var(--line); border-radius: 7px;
  background: var(--surface); box-shadow: var(--shadow); display: grid; place-items: center; cursor: pointer; color: var(--accent); padding: 0; }
.chip svg { width: 15px; height: 15px; }
.card { position: fixed; pointer-events: auto; width: min(400px, calc(100vw - 24px)); max-height: min(360px, 60vh); display: flex; flex-direction: column;
  border: 1px solid var(--line); border-radius: 12px; background: var(--surface); box-shadow: var(--shadow); overflow: hidden; }
.card-body { padding: 12px 14px; overflow: auto; }
.card-source { color: var(--muted); font-size: 12px; margin-bottom: 8px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.card-text { font-size: 14px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.card-text.loading { color: var(--muted); }
.card-text.error { color: #d92d20; }
.card-foot { display: flex; align-items: center; gap: 4px; padding: 6px 8px 6px 14px; border-top: 1px solid var(--line); color: var(--muted); font-size: 12px; }
.card-foot .grow { flex: 1; }
.card-foot select, .card-foot button { all: unset; padding: 3px 6px; border-radius: 6px; cursor: pointer; color: var(--muted); }
.card-foot select:hover, .card-foot button:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
.card-foot select:focus-visible, .card-foot button:focus-visible { outline: 2px solid var(--accent); }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation-duration: 2.4s !important; } }
`;

const ICON_TRANSLATE = `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h12M4 9.5h7" stroke-width="2" stroke-opacity=".6"/><path d="M6.4 11.4v2.7c0 .6.5 1.1 1.1 1.1H16" stroke-width="2"/></svg>`;
const ICON_MORE = `<svg viewBox="0 0 8 16" width="8" height="16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="4" r="1.3"/><circle cx="4" cy="8" r="1.3"/><circle cx="4" cy="12" r="1.3"/></svg>`;
const ICON_CLOSE = `<svg viewBox="0 0 12 12" width="10" height="10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="m2 2 8 8M10 2l-8 8"/></svg>`;

function svg(doc, markup) {
  const template = doc.createElement("template");
  template.innerHTML = markup;
  return template.content.firstChild;
}

export function createUi({ doc, win, languages, onToggle, onOpenOptions, onSetMode, onRetry, onTranslateText, onBallMove }) {
  const host = doc.createElement("yy-ui");
  host.setAttribute("data-yy-ui", "");
  const shadow = host.attachShadow({ mode: "closed" });
  const style = doc.createElement("style");
  style.textContent = UI_CSS;
  const layer = doc.createElement("div");
  layer.className = "layer";
  shadow.append(style, layer);
  let mounted = false;

  function mount() {
    if (mounted && host.isConnected) return;
    (doc.body || doc.documentElement).appendChild(host);
    mounted = true;
  }

  // ---------- 悬浮球 ----------
  let ball = null;
  let menu = null;
  let pageState = { status: "idle", mode: "bilingual" };

  function showBall(top) {
    mount();
    if (ball) return;
    ball = doc.createElement("div");
    ball.className = "ball";
    ball.style.top = `${Math.round(Math.min(0.92, Math.max(0.05, top)) * 100)}vh`;
    const main = doc.createElement("button");
    main.className = "ball-main";
    main.type = "button";
    main.append(svg(doc, ICON_TRANSLATE));
    const more = doc.createElement("button");
    more.className = "ball-more";
    more.type = "button";
    more.title = "更多";
    more.setAttribute("aria-label", "更多操作");
    more.append(svg(doc, ICON_MORE));
    ball.append(main, more);
    layer.append(ball);
    updateBall();

    // 竖直拖动；点击翻译
    let drag = null;
    main.addEventListener("pointerdown", (event) => {
      drag = { y: event.clientY, top: ball.getBoundingClientRect().top, moved: false };
      main.setPointerCapture(event.pointerId);
    });
    main.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const dy = event.clientY - drag.y;
      if (Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) {
        ball.classList.add("dragging");
        const max = win.innerHeight - ball.offsetHeight - 8;
        ball.style.top = `${Math.min(max, Math.max(8, drag.top + dy))}px`;
      }
    });
    main.addEventListener("pointerup", () => {
      const moved = drag?.moved;
      drag = null;
      ball.classList.remove("dragging");
      if (moved) onBallMove?.(ball.getBoundingClientRect().top / win.innerHeight);
      else onToggle();
    });
    main.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onToggle();
      }
    });
    more.addEventListener("click", () => (menu ? closeMenu() : openMenu()));
  }

  function hideBall() {
    ball?.remove();
    ball = null;
    closeMenu();
  }

  function updateBall() {
    if (!ball) return;
    ball.dataset.state = pageState.status;
    const main = ball.querySelector(".ball-main");
    const label = pageState.status === "idle" || pageState.status === "error" ? "翻译此页（Alt+A）" : "显示原文（Alt+A）";
    main.title = label;
    main.setAttribute("aria-label", label);
  }

  function openMenu() {
    closeMenu();
    menu = doc.createElement("div");
    menu.className = "menu";
    menu.setAttribute("role", "menu");
    const rect = ball.getBoundingClientRect();
    const item = (text, hint, handler) => {
      const button = doc.createElement("button");
      button.type = "button";
      button.setAttribute("role", "menuitem");
      const label = doc.createElement("span");
      label.textContent = text;
      button.append(label);
      if (hint) {
        const small = doc.createElement("span");
        small.className = "hint";
        small.textContent = hint;
        button.append(small);
      }
      button.addEventListener("click", () => {
        closeMenu();
        handler();
      });
      return button;
    };
    const translating = pageState.status !== "idle";
    menu.append(
      item(translating ? "显示原文" : "翻译此页", "Alt+A", onToggle),
      item(pageState.mode === "translation" ? "显示双语对照" : "只显示译文", "Alt+S", () => onSetMode(pageState.mode === "translation" ? "bilingual" : "translation")),
    );
    if (pageState.failed) menu.append(item(`重试失败的 ${pageState.failed} 段`, "", onRetry));
    menu.append(doc.createElement("hr"), item("设置", "", onOpenOptions));
    layer.append(menu);
    const height = menu.offsetHeight;
    menu.style.top = `${Math.min(win.innerHeight - height - 8, Math.max(8, rect.top + rect.height / 2 - height / 2))}px`;
    menu.style.right = `${win.innerWidth - rect.left + 8}px`;
    menu.querySelector("button")?.focus();
    setTimeout(() => doc.addEventListener("pointerdown", outsideMenu, true));
  }

  function outsideMenu(event) {
    if (!event.composedPath().includes(host)) closeMenu();
  }

  function closeMenu() {
    menu?.remove();
    menu = null;
    doc.removeEventListener("pointerdown", outsideMenu, true);
  }

  // ---------- 提示条 ----------
  let toast = null;
  let toastTimer = 0;

  function showToast(message, { action, duration = 4000 } = {}) {
    mount();
    hideToast();
    toast = doc.createElement("div");
    toast.className = "toast";
    toast.setAttribute("role", "status");
    const text = doc.createElement("span");
    text.className = "msg";
    text.textContent = message;
    toast.append(text);
    if (action) {
      const button = doc.createElement("button");
      button.className = "action";
      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("click", () => {
        hideToast();
        action.run();
      });
      toast.append(button);
    }
    const close = doc.createElement("button");
    close.className = "close";
    close.type = "button";
    close.setAttribute("aria-label", "关闭");
    close.append(svg(doc, ICON_CLOSE));
    close.addEventListener("click", hideToast);
    toast.append(close);
    layer.append(toast);
    win.requestAnimationFrame(() => toast?.classList.add("show"));
    if (duration) toastTimer = win.setTimeout(hideToast, duration);
  }

  function hideToast() {
    win.clearTimeout(toastTimer);
    toast?.remove();
    toast = null;
  }

  // ---------- 划词与悬停 ----------
  let chip = null;
  let card = null;
  let cardRequest = 0;

  function place(el, rect, { below = true } = {}) {
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    let left = Math.min(win.innerWidth - width - 12, Math.max(12, rect.left));
    let top = below ? rect.bottom + 8 : rect.top - height - 8;
    if (top + height > win.innerHeight - 8) top = rect.top - height - 8;
    if (top < 8) top = Math.min(win.innerHeight - height - 8, rect.bottom + 8);
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(8, top)}px`;
  }

  function showChip(rect, text) {
    mount();
    hideChip();
    chip = doc.createElement("button");
    chip.className = "chip";
    chip.type = "button";
    chip.title = "翻译选中内容";
    chip.setAttribute("aria-label", "翻译选中内容");
    chip.append(svg(doc, ICON_TRANSLATE));
    layer.append(chip);
    place(chip, { left: rect.right - 13, right: rect.right, top: rect.top, bottom: rect.bottom });
    chip.addEventListener("pointerdown", (event) => event.preventDefault());
    chip.addEventListener("click", () => {
      hideChip();
      showCard(rect, text);
    });
  }

  function hideChip() {
    chip?.remove();
    chip = null;
  }

  async function showCard(rect, text, { to } = {}) {
    mount();
    hideCard();
    const request = ++cardRequest;
    card = doc.createElement("div");
    card.className = "card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "翻译结果");
    const body = doc.createElement("div");
    body.className = "card-body";
    const source = doc.createElement("div");
    source.className = "card-source";
    source.textContent = text;
    const output = doc.createElement("div");
    output.className = "card-text loading";
    output.textContent = "翻译中…";
    body.append(source, output);
    const foot = doc.createElement("div");
    foot.className = "card-foot";
    const service = doc.createElement("span");
    service.className = "grow";
    const select = doc.createElement("select");
    select.setAttribute("aria-label", "目标语言");
    for (const lang of languages()) {
      const option = doc.createElement("option");
      option.value = lang.code;
      option.textContent = lang.name;
      select.append(option);
    }
    const copy = doc.createElement("button");
    copy.type = "button";
    copy.textContent = "复制";
    copy.disabled = true;
    const close = doc.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", "关闭");
    close.append(svg(doc, ICON_CLOSE));
    close.addEventListener("click", hideCard);
    foot.append(service, select, copy, close);
    card.append(body, foot);
    layer.append(card);
    place(card, rect);
    setTimeout(() => doc.addEventListener("pointerdown", outsideCard, true));

    const run = async (target) => {
      output.className = "card-text loading";
      output.textContent = "翻译中…";
      copy.disabled = true;
      const result = await onTranslateText(text, target);
      if (request !== cardRequest) return;
      select.value = result.to;
      if (result.error) {
        output.className = "card-text error";
        output.textContent = result.error.message || "翻译失败";
      } else {
        output.className = "card-text";
        output.textContent = result.text;
        copy.disabled = false;
      }
      service.textContent = result.serviceName || "";
      place(card, rect);
    };
    select.addEventListener("change", () => run(select.value));
    copy.addEventListener("click", async () => {
      try {
        await win.navigator.clipboard.writeText(output.textContent);
        copy.textContent = "已复制";
        win.setTimeout(() => (copy.textContent = "复制"), 1200);
      } catch {
        copy.textContent = "复制失败";
      }
    });
    await run(to);
  }

  function outsideCard(event) {
    if (!event.composedPath().includes(host)) hideCard();
  }

  function hideCard() {
    cardRequest += 1;
    card?.remove();
    card = null;
    doc.removeEventListener("pointerdown", outsideCard, true);
  }

  function owns(event) {
    return event.composedPath?.().includes(host) || event.target === host;
  }

  function setPageState(state) {
    pageState = state;
    updateBall();
  }

  function destroy() {
    hideToast();
    hideCard();
    hideChip();
    hideBall();
    host.remove();
  }

  return { showBall, hideBall, setPageState, showToast, hideToast, showChip, hideChip, showCard, hideCard, owns, destroy, host };
}
