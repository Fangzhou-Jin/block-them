export const MessageType = {
  GET_STATE: "GET_STATE",
  ADD_TO_QUEUE: "ADD_TO_QUEUE",
  REMOVE_FROM_QUEUE: "REMOVE_FROM_QUEUE",
  UPDATE_QUEUE_ITEM: "UPDATE_QUEUE_ITEM",
  SET_QUEUE: "SET_QUEUE",
  CLEAR_HISTORY: "CLEAR_HISTORY",
  MARK_BLOCKED: "MARK_BLOCKED",
  IS_BLOCKED: "IS_BLOCKED",
  BLOCK_USER: "BLOCK_USER",
  BLOCK_QUEUE: "BLOCK_QUEUE",
  USER_BLOCKED: "USER_BLOCKED",
  STATE_CHANGED: "STATE_CHANGED",
};

export function sendMessage(message) {
  return chrome.runtime.sendMessage(message);
}

export async function sendToXTab(message) {
  const tabs = await chrome.tabs.query({
    url: ["https://x.com/*", "https://twitter.com/*"],
  });
  if (!tabs.length) {
    throw new Error("请先打开并登录 x.com");
  }
  const active = tabs.find((t) => t.active) || tabs[0];
  return chrome.tabs.sendMessage(active.id, message);
}

export function broadcastToXTabs(message) {
  return chrome.tabs.query({ url: ["https://x.com/*", "https://twitter.com/*"] }).then((tabs) =>
    Promise.allSettled(tabs.map((tab) => chrome.tabs.sendMessage(tab.id, message)))
  );
}
