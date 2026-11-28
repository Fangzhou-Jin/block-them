const STORAGE_KEYS = {
  queue: "blockQueue",
  history: "blockHistory",
  blockedSet: "blockedHandles",
};

const DEFAULTS = {
  [STORAGE_KEYS.queue]: [],
  [STORAGE_KEYS.history]: [],
  [STORAGE_KEYS.blockedSet]: {},
};

export async function getState() {
  const data = await chrome.storage.local.get(DEFAULTS);
  return {
    queue: data[STORAGE_KEYS.queue] || [],
    history: data[STORAGE_KEYS.history] || [],
    blockedHandles: data[STORAGE_KEYS.blockedSet] || {},
  };
}

export async function setQueue(queue) {
  await chrome.storage.local.set({ [STORAGE_KEYS.queue]: queue });
}

export async function setHistory(history) {
  await chrome.storage.local.set({ [STORAGE_KEYS.history]: history });
}

export async function markBlocked(handle, meta = {}) {
  const key = normalizeHandle(handle);
  if (!key) return;
  const state = await getState();
  const blockedHandles = {
    ...state.blockedHandles,
    [key]: {
      handle: key,
      blockedAt: Date.now(),
      ...meta,
    },
  };
  const history = [
    { handle: key, blockedAt: Date.now(), ...meta },
    ...state.history.filter((item) => normalizeHandle(item.handle) !== key),
  ].slice(0, 200);
  await chrome.storage.local.set({
    [STORAGE_KEYS.blockedSet]: blockedHandles,
    [STORAGE_KEYS.history]: history,
  });
}

export async function isBlocked(handle) {
  const key = normalizeHandle(handle);
  if (!key) return false;
  const state = await getState();
  return Boolean(state.blockedHandles[key]);
}

export async function clearHistory() {
  await chrome.storage.local.set({ [STORAGE_KEYS.history]: [] });
}

export async function clearBlocked() {
  await chrome.storage.local.set({ [STORAGE_KEYS.blockedSet]: {} });
}

export function normalizeHandle(raw) {
  if (!raw) return "";
  let value = String(raw).trim();
  value = value.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "");
  value = value.split(/[/?#]/)[0] || "";
  value = value.replace(/^@/, "").trim();
  if (!value || /^(home|explore|search|settings|i|messages|notifications|compose)$/i.test(value)) {
    return "";
  }
  return value.toLowerCase();
}

export { STORAGE_KEYS };
