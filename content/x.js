(() => {
  const X = globalThis.BlockThemX;
  if (!X) {
    console.error("[Block Them] platforms/x.js not loaded");
    return;
  }

  const ATTR_MARK = "data-bt-marked";
  const blockedCache = new Set();
  let toastEl = null;
  let toastTimer = null;
  let lastPath = location.pathname;

  const ICON_BLOCK = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/>
      <path d="M7 7l10 10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`;

  const ICON_CHECK = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

  const ICON_SPIN = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" opacity="0.25"/>
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`;

  function showToast(message, type = "ok") {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "bt-toast";
      document.documentElement.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.remove("is-ok", "is-error");
    toastEl.classList.add(type === "error" ? "is-error" : "is-ok", "is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 2600);
  }

  function setButtonState(btn, state) {
    btn.classList.remove("is-loading", "is-blocked", "is-error");
    btn.disabled = false;
    if (state === "loading") {
      btn.disabled = true;
      btn.classList.add("is-loading");
      btn.innerHTML = ICON_SPIN;
      btn.title = "拉黑中…";
      return;
    }
    if (state === "blocked") {
      btn.disabled = true;
      btn.classList.add("is-blocked");
      btn.innerHTML = ICON_CHECK;
      btn.title = "已拉黑";
      return;
    }
    if (state === "error") {
      btn.classList.add("is-error");
      btn.innerHTML = ICON_BLOCK;
      btn.title = "拉黑失败，点击重试";
      return;
    }
    btn.innerHTML = ICON_BLOCK;
    btn.title = "一键拉黑";
  }

  async function refreshBlockedCache() {
    try {
      const res = await chrome.runtime.sendMessage({ type: "IS_BLOCKED", handles: [] , all: true });
      if (res?.blockedHandles) {
        blockedCache.clear();
        Object.keys(res.blockedHandles).forEach((h) => blockedCache.add(h));
      }
    } catch {
      /* ignore */
    }
  }

  async function notifyBlocked(handle, meta = {}) {
    const key = X.normalizeHandle(handle);
    if (!key) return;
    blockedCache.add(key);
    try {
      await chrome.runtime.sendMessage({
        type: "MARK_BLOCKED",
        handle: key,
        meta,
      });
    } catch {
      /* ignore */
    }
  }

  async function performBlock({ userId, handle, fallbackRoot, button }) {
    const key = X.normalizeHandle(handle);
    if (!key && !userId) {
      showToast("无法识别用户", "error");
      return { ok: false, message: "无法识别用户" };
    }

    const own = X.getOwnHandle();
    if (key && own && key === own) {
      showToast("不能拉黑自己", "error");
      return { ok: false, message: "不能拉黑自己" };
    }

    if (button) setButtonState(button, "loading");

    const result = await X.blockUser({ userId, handle: key, fallbackRoot });
    if (result.ok) {
      await notifyBlocked(key || result.handle, {
        userId: userId || result.userId || "",
        source: "content",
      });
      if (button) setButtonState(button, "blocked");
      showToast(`已拉黑 @${key || result.handle}`, "ok");
      syncButtonsForHandle(key || result.handle);
      return result;
    }

    if (button) setButtonState(button, "error");
    showToast(result.message || "拉黑失败", "error");
    return result;
  }

  function syncButtonsForHandle(handle) {
    const key = X.normalizeHandle(handle);
    if (!key) return;
    document.querySelectorAll(`.bt-block-btn[data-bt-handle="${key}"]`).forEach((btn) => {
      setButtonState(btn, "blocked");
    });
  }

  function createButton({ handle, userId, fallbackRoot }) {
    const key = X.normalizeHandle(handle);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bt-block-btn";
    btn.dataset.btHandle = key;
    if (userId) btn.dataset.btUserId = userId;
    setButtonState(btn, blockedCache.has(key) ? "blocked" : "idle");

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (btn.disabled) return;
      performBlock({
        userId: btn.dataset.btUserId || userId || "",
        handle: key,
        fallbackRoot,
        button: btn,
      });
    });

    return btn;
  }

  function findAvatarAnchor(article) {
    return (
      article.querySelector('[data-testid="Tweet-User-Avatar"]') ||
      article.querySelector('[data-testid^="UserAvatar-Container"]') ||
      article.querySelector('a[href^="/"][role="link"] img')?.closest("a") ||
      null
    );
  }

  function injectNearAvatar(container, avatarEl, user, fallbackRoot) {
    if (!avatarEl) return;
    const host =
      avatarEl.closest('[data-testid="Tweet-User-Avatar"]') ||
      avatarEl.closest('[data-testid^="UserAvatar-Container"]') ||
      avatarEl.parentElement;
    if (!host || host.querySelector(".bt-block-btn")) return;

    if (getComputedStyle(host).position === "static") {
      host.style.position = "relative";
    }
    host.classList.add("bt-avatar-wrap");
    host.setAttribute(ATTR_MARK, "1");

    const btn = createButton({
      handle: user.handle,
      userId: user.userId,
      fallbackRoot: fallbackRoot || container,
    });
    host.appendChild(btn);
  }

  function injectOnArticle(article) {
    if (!article || article.getAttribute(ATTR_MARK) === "1") return;
    const user = X.extractUserFromArticle(article);
    if (!user.handle) return;

    const own = X.getOwnHandle();
    if (own && user.handle === own) {
      article.setAttribute(ATTR_MARK, "skip");
      return;
    }

    const avatar =
      article.querySelector('[data-testid="Tweet-User-Avatar"]') ||
      findAvatarAnchor(article);
    if (avatar) {
      injectNearAvatar(article, avatar, user, article);
      article.setAttribute(ATTR_MARK, "1");
      return;
    }

    // fallback: put next to caret / actions
    const caret = article.querySelector('[data-testid="caret"]');
    if (caret && !article.querySelector(".bt-block-btn")) {
      const btn = createButton({
        handle: user.handle,
        userId: user.userId,
        fallbackRoot: article,
      });
      caret.parentElement?.insertBefore(btn, caret);
      article.setAttribute(ATTR_MARK, "1");
    }
  }

  function injectOnUserCell(cell) {
    if (!cell || cell.getAttribute(ATTR_MARK) === "1") return;
    const handle = X.extractHandleFromNode(cell);
    const userId = X.extractUserIdFromNode(cell);
    if (!handle) return;
    const own = X.getOwnHandle();
    if (own && handle === own) {
      cell.setAttribute(ATTR_MARK, "skip");
      return;
    }
    const avatar =
      cell.querySelector('[data-testid^="UserAvatar-Container"]') ||
      cell.querySelector('a[href^="/"] img')?.closest("a");
    if (avatar) {
      injectNearAvatar(cell, avatar, { handle, userId }, cell);
    } else if (!cell.querySelector(".bt-block-btn")) {
      const btn = createButton({ handle, userId, fallbackRoot: cell });
      cell.appendChild(btn);
    }
    cell.setAttribute(ATTR_MARK, "1");
  }

  function injectOnProfile() {
    const user = X.extractUserFromProfile();
    if (!user.handle) return;
    const own = X.getOwnHandle();
    if (own && user.handle === own) return;

    const nameBlock =
      document.querySelector('[data-testid="UserName"]') ||
      document.querySelector('[data-testid="UserName"]')?.parentElement;
    if (!nameBlock) return;

    const host = nameBlock.parentElement || nameBlock;
    if (host.querySelector(".bt-block-btn")) {
      const existing = host.querySelector(".bt-block-btn");
      if (blockedCache.has(user.handle)) setButtonState(existing, "blocked");
      return;
    }

    let slot = host.querySelector(".bt-profile-btn-slot");
    if (!slot) {
      slot = document.createElement("span");
      slot.className = "bt-profile-btn-slot";
      host.appendChild(slot);
    }
    slot.appendChild(
      createButton({
        handle: user.handle,
        userId: user.userId,
        fallbackRoot: document.querySelector('[data-testid="primaryColumn"]'),
      })
    );
  }

  function scan() {
    document.querySelectorAll('article[data-testid="tweet"]').forEach(injectOnArticle);
    document.querySelectorAll('[data-testid="UserCell"]').forEach(injectOnUserCell);
    if (/^\/[A-Za-z0-9_]{1,15}\/?$/.test(location.pathname)) {
      injectOnProfile();
    }
  }

  function onRouteMaybeChanged() {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      // allow new nodes
      document.querySelectorAll(`[${ATTR_MARK}]`).forEach((el) => {
        // keep tweet marks; profile needs refresh
        if (el.classList?.contains("bt-profile-btn-slot")) el.remove();
      });
    }
    scan();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message?.type) return;

    if (message.type === "BLOCK_USER") {
      (async () => {
        const result = await performBlock({
          userId: message.userId || "",
          handle: message.handle || "",
          fallbackRoot: null,
          button: null,
        });
        sendResponse(result);
      })();
      return true;
    }

    if (message.type === "BLOCK_QUEUE") {
      (async () => {
        const items = Array.isArray(message.items) ? message.items : [];
        const results = [];
        for (const item of items) {
          const result = await performBlock({
            userId: item.userId || "",
            handle: item.handle || "",
            fallbackRoot: null,
            button: null,
          });
          results.push({ handle: X.normalizeHandle(item.handle), ...result });
          await X.sleep(message.delayMs || 900);
          if (result.fatal || result.rateLimited) break;
        }
        sendResponse({ results });
      })();
      return true;
    }

    if (message.type === "USER_BLOCKED") {
      const key = X.normalizeHandle(message.handle);
      if (key) {
        blockedCache.add(key);
        syncButtonsForHandle(key);
      }
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "PING") {
      sendResponse({ ok: true, platform: "x" });
      return;
    }
  });

  const observer = new MutationObserver(() => {
    onRouteMaybeChanged();
  });

  async function init() {
    await refreshBlockedCache();
    scan();
    observer.observe(document.body, { childList: true, subtree: true });
    setInterval(onRouteMaybeChanged, 1500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
