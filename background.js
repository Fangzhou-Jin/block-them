import {
  getState,
  setQueue,
  markBlocked,
  clearHistory,
  normalizeHandle,
} from "./shared/storage.js";
import { MessageType, broadcastToXTabs } from "./shared/messaging.js";

function makeQueueItem(handle, extra = {}) {
  const key = normalizeHandle(handle);
  return {
    id: `${key}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    handle: key,
    status: "pending",
    error: "",
    addedAt: Date.now(),
    ...extra,
  };
}

async function findXTab() {
  const tabs = await chrome.tabs.query({
    url: ["https://x.com/*", "https://twitter.com/*"],
  });
  if (!tabs.length) return null;
  return tabs.find((t) => t.active && t.url) || tabs[0];
}

async function ensureContentReady(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: "PING" });
    if (pong?.ok) return true;
  } catch {
    /* inject */
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["platforms/x.js", "content/x.js"],
    });
  } catch (err) {
    console.warn("[Block Them] inject script failed", err);
    return false;
  }
  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["content/x.css"],
    });
  } catch {
    /* CSS may already be present from content_scripts */
  }
  return true;
}

async function sendBlockToTab(payload) {
  const tab = await findXTab();
  if (!tab?.id) {
    return { ok: false, fatal: true, message: "请先打开并登录 x.com" };
  }
  const ready = await ensureContentReady(tab.id);
  if (!ready) {
    return { ok: false, fatal: true, message: "无法连接页面脚本，请刷新 x.com 后重试" };
  }
  return chrome.tabs.sendMessage(tab.id, payload);
}

async function updateQueueItem(id, patch) {
  const state = await getState();
  const queue = state.queue.map((item) =>
    item.id === id ? { ...item, ...patch } : item
  );
  await setQueue(queue);
  return queue;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case MessageType.GET_STATE:
      case "GET_STATE": {
        sendResponse({ ok: true, ...(await getState()) });
        break;
      }

      case MessageType.ADD_TO_QUEUE:
      case "ADD_TO_QUEUE": {
        const handle = normalizeHandle(message.handle);
        if (!handle) {
          sendResponse({ ok: false, message: "无效的用户名或链接" });
          break;
        }
        const state = await getState();
        if (state.queue.some((q) => q.handle === handle && q.status !== "blocked")) {
          sendResponse({ ok: false, message: `@${handle} 已在列表中` });
          break;
        }
        const item = makeQueueItem(handle, {
          userId: message.userId || "",
          status: state.blockedHandles[handle] ? "blocked" : "pending",
        });
        const queue = [item, ...state.queue];
        await setQueue(queue);
        sendResponse({ ok: true, queue, item });
        break;
      }

      case MessageType.REMOVE_FROM_QUEUE:
      case "REMOVE_FROM_QUEUE": {
        const state = await getState();
        const queue = state.queue.filter((q) => q.id !== message.id);
        await setQueue(queue);
        sendResponse({ ok: true, queue });
        break;
      }

      case MessageType.SET_QUEUE:
      case "SET_QUEUE": {
        await setQueue(Array.isArray(message.queue) ? message.queue : []);
        sendResponse({ ok: true, queue: (await getState()).queue });
        break;
      }

      case MessageType.CLEAR_HISTORY:
      case "CLEAR_HISTORY": {
        await clearHistory();
        sendResponse({ ok: true, ...(await getState()) });
        break;
      }

      case MessageType.MARK_BLOCKED:
      case "MARK_BLOCKED": {
        const handle = normalizeHandle(message.handle);
        await markBlocked(handle, message.meta || {});
        const state = await getState();
        const queue = state.queue.map((q) =>
          q.handle === handle ? { ...q, status: "blocked", error: "" } : q
        );
        await setQueue(queue);
        await broadcastToXTabs({ type: "USER_BLOCKED", handle });
        sendResponse({ ok: true, ...(await getState()) });
        break;
      }

      case MessageType.IS_BLOCKED:
      case "IS_BLOCKED": {
        const state = await getState();
        if (message.all) {
          sendResponse({ ok: true, blockedHandles: state.blockedHandles });
          break;
        }
        const handle = normalizeHandle(message.handle);
        sendResponse({
          ok: true,
          blocked: Boolean(state.blockedHandles[handle]),
          blockedHandles: state.blockedHandles,
        });
        break;
      }

      case MessageType.BLOCK_USER:
      case "BLOCK_USER": {
        const handle = normalizeHandle(message.handle);
        if (message.queueId) {
          await updateQueueItem(message.queueId, { status: "blocking", error: "" });
        }
        const result = await sendBlockToTab({
          type: "BLOCK_USER",
          handle,
          userId: message.userId || "",
        });
        if (result?.ok) {
          await markBlocked(handle, { userId: message.userId || "", source: "popup" });
          if (message.queueId) {
            await updateQueueItem(message.queueId, { status: "blocked", error: "" });
          }
          await broadcastToXTabs({ type: "USER_BLOCKED", handle });
        } else if (message.queueId) {
          await updateQueueItem(message.queueId, {
            status: "failed",
            error: result?.message || "拉黑失败",
          });
        }
        sendResponse({ ...(result || { ok: false, message: "未知错误" }), ...(await getState()) });
        break;
      }

      case MessageType.BLOCK_QUEUE:
      case "BLOCK_QUEUE": {
        const state = await getState();
        const targets = state.queue.filter((q) => q.status === "pending" || q.status === "failed");
        if (!targets.length) {
          sendResponse({ ok: false, message: "没有待拉黑用户", ...(await getState()) });
          break;
        }

        // mark all blocking first for UI
        let queue = state.queue.map((q) =>
          targets.some((t) => t.id === q.id) ? { ...q, status: "blocking", error: "" } : q
        );
        await setQueue(queue);

        const result = await sendBlockToTab({
          type: "BLOCK_QUEUE",
          items: targets.map((t) => ({ handle: t.handle, userId: t.userId || "" })),
          delayMs: 900,
        });

        const resultMap = new Map(
          (result?.results || []).map((r) => [normalizeHandle(r.handle), r])
        );

        queue = (await getState()).queue.map((q) => {
          const r = resultMap.get(q.handle);
          if (!r) {
            // not processed (stopped early)
            if (q.status === "blocking") {
              return { ...q, status: "pending" };
            }
            return q;
          }
          if (r.ok) {
            return { ...q, status: "blocked", error: "" };
          }
          return { ...q, status: "failed", error: r.message || "拉黑失败" };
        });
        await setQueue(queue);

        for (const [handle, r] of resultMap) {
          if (r.ok) {
            await markBlocked(handle, { source: "popup-batch" });
            await broadcastToXTabs({ type: "USER_BLOCKED", handle });
          }
        }

        sendResponse({
          ok: true,
          results: result?.results || [],
          ...(await getState()),
        });
        break;
      }

      default:
        sendResponse({ ok: false, message: `Unknown message: ${message?.type}` });
    }
  })().catch((err) => {
    sendResponse({ ok: false, message: err?.message || String(err) });
  });

  return true;
});
