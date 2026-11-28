/**
 * X (Twitter) platform adapter — loaded as a classic content-script before content/x.js.
 * Exposes globalThis.BlockThemX
 */
(() => {
  const WEB_BEARER =
    "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";

  function getCookie(name) {
    const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : "";
  }

  function normalizeHandle(raw) {
    if (!raw) return "";
    let value = String(raw).trim();
    value = value.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "");
    value = value.split(/[/?#]/)[0] || "";
    value = value.replace(/^@/, "").trim();
    if (
      !value ||
      /^(home|explore|search|settings|i|messages|notifications|compose|login|signup)$/i.test(value)
    ) {
      return "";
    }
    return value.toLowerCase();
  }

  function getOwnHandle() {
    const profileLink =
      document.querySelector('[data-testid="AppTabBar_Profile_Link"]') ||
      document.querySelector('nav[aria-label="Primary"] a[href^="/"][aria-label="Profile"]') ||
      document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    const href = profileLink?.getAttribute("href") || "";
    return normalizeHandle(href);
  }

  function createResult(partial = {}) {
    return {
      ok: false,
      fatal: false,
      rateLimited: false,
      message: "",
      reset: 0,
      ...partial,
    };
  }

  async function apiBlock({ userId, handle }) {
    const ct0 = getCookie("ct0");
    if (!ct0) {
      return createResult({
        fatal: true,
        message: "无法读取 X 登录会话，请先登录 x.com",
      });
    }

    const screenName = normalizeHandle(handle);
    const body = new URLSearchParams(
      userId ? { user_id: String(userId) } : { screen_name: screenName }
    );

    if (!userId && !screenName) {
      return createResult({ message: "缺少 user_id 或 screen_name" });
    }

    let res;
    try {
      res = await fetch(`${location.origin}/i/api/1.1/blocks/create.json`, {
        method: "POST",
        credentials: "include",
        headers: {
          authorization: `Bearer ${WEB_BEARER}`,
          "content-type": "application/x-www-form-urlencoded",
          "x-csrf-token": ct0,
          "x-twitter-active-user": "yes",
          "x-twitter-auth-type": "OAuth2Session",
          "x-twitter-client-language": "en",
        },
        body: body.toString(),
      });
    } catch (err) {
      return createResult({ message: `网络错误: ${err?.message || err}` });
    }

    if (res.ok) {
      return createResult({ ok: true, message: "已拉黑" });
    }

    let detail = "";
    try {
      const json = await res.json();
      detail = json?.errors?.[0]?.message || "";
    } catch {
      /* ignore */
    }

    if (res.status === 429) {
      const reset = Number(res.headers.get("x-rate-limit-reset")) || 0;
      return createResult({
        rateLimited: true,
        reset,
        message: "请求过于频繁，请稍后再试",
      });
    }

    if (res.status === 401) {
      return createResult({
        fatal: true,
        message: "会话已失效 (401)，请重新登录 X",
      });
    }

    // Already blocked is often still a success-ish state depending on API
    if (/already/i.test(detail) || res.status === 403) {
      // 403 can mean blocked already or restricted; treat soft success if message hints
      if (/block/i.test(detail) && /already/i.test(detail)) {
        return createResult({ ok: true, message: "已在黑名单中" });
      }
    }

    return createResult({
      message: `HTTP ${res.status}${detail ? `: ${detail}` : ""}`,
    });
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function clickFallbackBlock(articleOrCell) {
    if (!articleOrCell) return false;
    const caret =
      articleOrCell.querySelector('[data-testid="caret"]') ||
      articleOrCell.querySelector('[aria-label="More"]') ||
      articleOrCell.querySelector('[data-testid="userActions"]');
    if (!caret) return false;

    caret.click();
    await sleep(350);

    const items = Array.from(
      document.querySelectorAll('[role="menuitem"], [data-testid="Dropdown"] [role="menuitem"]')
    );
    const blockItem = items.find((el) => /block @|拉黑 @|屏蔽 @|Block @/i.test(el.textContent || ""));
    if (!blockItem) {
      document.body.click();
      return false;
    }
    blockItem.click();
    await sleep(350);

    const confirm =
      document.querySelector('[data-testid="confirmationSheetConfirm"]') ||
      Array.from(document.querySelectorAll('[role="button"]')).find((el) =>
        /^(Block|拉黑|屏蔽)$/i.test((el.textContent || "").trim())
      );
    if (confirm) {
      confirm.click();
      await sleep(200);
      return true;
    }
    return false;
  }

  /**
   * @param {{ userId?: string, handle?: string, fallbackRoot?: Element }} opts
   */
  async function blockUser(opts = {}) {
    const handle = normalizeHandle(opts.handle);
    const own = getOwnHandle();
    if (handle && own && handle === own) {
      return createResult({ message: "不能拉黑自己" });
    }

    const apiResult = await apiBlock({ userId: opts.userId, handle });
    if (apiResult.ok || apiResult.fatal || apiResult.rateLimited) {
      return { ...apiResult, handle, userId: opts.userId || "" };
    }

    if (opts.fallbackRoot) {
      const clicked = await clickFallbackBlock(opts.fallbackRoot);
      if (clicked) {
        return createResult({
          ok: true,
          handle,
          userId: opts.userId || "",
          message: "已通过原生菜单拉黑",
        });
      }
    }

    return { ...apiResult, handle, userId: opts.userId || "" };
  }

  function extractUserIdFromNode(root) {
    if (!root) return "";
    for (const el of root.querySelectorAll("[data-testid]")) {
      const testId = el.getAttribute("data-testid") || "";
      const match = /^(\d+)-(?:follow|unfollow|userActions|block|mute)/.exec(testId);
      if (match) return match[1];
    }
    // user cell sometimes has id in avatar link path /i/user/123
    for (const a of root.querySelectorAll('a[href*="/i/user/"]')) {
      const m = /\/i\/user\/(\d+)/.exec(a.getAttribute("href") || "");
      if (m) return m[1];
    }
    return "";
  }

  function extractHandleFromNode(root) {
    if (!root) return "";
    const links = root.querySelectorAll('a[href^="/"]');
    for (const a of links) {
      const href = a.getAttribute("href") || "";
      const path = href.split("?")[0].replace(/\/$/, "");
      if (!/^\/[A-Za-z0-9_]{1,15}$/.test(path)) continue;
      const handle = normalizeHandle(path);
      if (handle) return handle;
    }
    const userName =
      root.querySelector('[data-testid="User-Name"]') ||
      root.querySelector('[data-testid="UserName"]');
    if (userName) {
      const text = userName.textContent || "";
      const m = /@([A-Za-z0-9_]{1,15})/.exec(text);
      if (m) return normalizeHandle(m[1]);
    }
    return "";
  }

  function extractUserFromArticle(article) {
    const handle = extractHandleFromNode(article);
    const userId = extractUserIdFromNode(article);
    return { handle, userId, root: article };
  }

  function extractUserFromProfile() {
    const path = location.pathname.split("?")[0].replace(/\/$/, "");
    const handle = normalizeHandle(path.split("/")[1] || "");
    const header =
      document.querySelector('[data-testid="UserName"]')?.closest("div") ||
      document.querySelector('[data-testid="UserAvatar-Container-unknown"]')?.parentElement ||
      null;
    let userId = "";
    const primaryColumn = document.querySelector('[data-testid="primaryColumn"]');
    if (primaryColumn) {
      userId = extractUserIdFromNode(primaryColumn);
    }
    return { handle, userId, root: header || primaryColumn };
  }

  globalThis.BlockThemX = {
    id: "x",
    name: "X",
    WEB_BEARER,
    getCookie,
    normalizeHandle,
    getOwnHandle,
    blockUser,
    apiBlock,
    extractUserIdFromNode,
    extractHandleFromNode,
    extractUserFromArticle,
    extractUserFromProfile,
    createResult,
    sleep,
  };
})();
