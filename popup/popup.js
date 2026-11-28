import { MessageType } from "../shared/messaging.js";

const els = {
  input: document.getElementById("handle-input"),
  addBtn: document.getElementById("add-btn"),
  blockAllBtn: document.getElementById("block-all-btn"),
  clearDoneBtn: document.getElementById("clear-done-btn"),
  clearHistoryBtn: document.getElementById("clear-history-btn"),
  queueList: document.getElementById("queue-list"),
  historyList: document.getElementById("history-list"),
  queueEmpty: document.getElementById("queue-empty"),
  historyEmpty: document.getElementById("history-empty"),
  queueCount: document.getElementById("queue-count"),
  historyCount: document.getElementById("history-count"),
  statusMsg: document.getElementById("status-msg"),
};

let state = { queue: [], history: [], blockedHandles: {} };
let busy = false;

function setStatus(text, isError = false) {
  if (!text) {
    els.statusMsg.hidden = true;
    els.statusMsg.textContent = "";
    return;
  }
  els.statusMsg.hidden = false;
  els.statusMsg.textContent = text;
  els.statusMsg.classList.toggle("is-error", isError);
}

async function api(message) {
  return chrome.runtime.sendMessage(message);
}

function statusLabel(status) {
  switch (status) {
    case "pending":
      return "待拉黑";
    case "blocking":
      return "拉黑中";
    case "blocked":
      return "已拉黑";
    case "failed":
      return "失败";
    default:
      return status || "";
  }
}

function renderQueue() {
  els.queueList.innerHTML = "";
  const items = state.queue || [];
  els.queueCount.textContent = String(items.length);
  els.queueEmpty.hidden = items.length > 0;

  for (const item of items) {
    const li = document.createElement("li");

    const handle = document.createElement("div");
    handle.className = "handle";
    handle.textContent = `@${item.handle}`;
    if (item.error) handle.title = item.error;

    const status = document.createElement("span");
    status.className = `status ${item.status || "pending"}`;
    status.textContent = item.error && item.status === "failed" ? item.error : statusLabel(item.status);

    const actions = document.createElement("div");
    actions.className = "actions";

    if (item.status !== "blocked" && item.status !== "blocking") {
      const blockBtn = document.createElement("button");
      blockBtn.type = "button";
      blockBtn.className = "tiny primary";
      blockBtn.textContent = "拉黑";
      blockBtn.disabled = busy;
      blockBtn.addEventListener("click", () => blockOne(item));
      actions.appendChild(blockBtn);
    }

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "danger-text tiny";
    removeBtn.textContent = "移除";
    removeBtn.disabled = busy && item.status === "blocking";
    removeBtn.addEventListener("click", () => removeItem(item.id));
    actions.appendChild(removeBtn);

    li.append(handle, status, actions);
    els.queueList.appendChild(li);
  }

  const pendingCount = items.filter((i) => i.status === "pending" || i.status === "failed").length;
  els.blockAllBtn.disabled = busy || pendingCount === 0;
  els.clearDoneBtn.disabled = busy || !items.some((i) => i.status === "blocked");
}

function renderHistory() {
  els.historyList.innerHTML = "";
  const items = state.history || [];
  els.historyCount.textContent = String(items.length);
  els.historyEmpty.hidden = items.length > 0;
  els.clearHistoryBtn.disabled = busy || items.length === 0;

  for (const item of items.slice(0, 30)) {
    const li = document.createElement("li");
    const handle = document.createElement("div");
    handle.className = "handle";
    handle.textContent = `@${item.handle}`;
    const when = document.createElement("span");
    when.className = "status blocked";
    when.textContent = formatTime(item.blockedAt);
    li.append(handle, when);
    els.historyList.appendChild(li);
  }
}

function formatTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function render() {
  renderQueue();
  renderHistory();
}

async function refresh() {
  const res = await api({ type: MessageType.GET_STATE });
  if (!res?.ok) {
    setStatus(res?.message || "读取状态失败", true);
    return;
  }
  state = res;
  render();
}

async function addHandle() {
  const value = els.input.value.trim();
  if (!value) return;
  setStatus("");
  const res = await api({ type: MessageType.ADD_TO_QUEUE, handle: value });
  if (!res?.ok) {
    setStatus(res?.message || "添加失败", true);
    return;
  }
  els.input.value = "";
  state.queue = res.queue;
  renderQueue();
  setStatus(`已添加 @${res.item.handle}`);
}

async function removeItem(id) {
  const res = await api({ type: MessageType.REMOVE_FROM_QUEUE, id });
  if (res?.ok) {
    state.queue = res.queue;
    renderQueue();
  }
}

async function blockOne(item) {
  busy = true;
  render();
  setStatus(`正在拉黑 @${item.handle}…`);
  const res = await api({
    type: MessageType.BLOCK_USER,
    handle: item.handle,
    userId: item.userId || "",
    queueId: item.id,
  });
  busy = false;
  if (res?.queue) state.queue = res.queue;
  if (res?.history) state.history = res.history;
  if (res?.blockedHandles) state.blockedHandles = res.blockedHandles;
  render();
  if (res?.ok) {
    setStatus(`已拉黑 @${item.handle}`);
  } else {
    setStatus(res?.message || "拉黑失败", true);
  }
}

async function blockAll() {
  busy = true;
  render();
  setStatus("正在批量拉黑…");
  const res = await api({ type: MessageType.BLOCK_QUEUE });
  busy = false;
  if (res?.queue) state.queue = res.queue;
  if (res?.history) state.history = res.history;
  if (res?.blockedHandles) state.blockedHandles = res.blockedHandles;
  render();

  const results = res?.results || [];
  const okCount = results.filter((r) => r.ok).length;
  const failCount = results.length - okCount;
  if (!res?.ok && res?.message) {
    setStatus(res.message, true);
  } else {
    setStatus(`完成：成功 ${okCount}，失败 ${failCount}${failCount ? "（可重试失败项）" : ""}`, failCount > 0);
  }
}

async function clearDone() {
  const queue = (state.queue || []).filter((q) => q.status !== "blocked");
  const res = await api({ type: MessageType.SET_QUEUE, queue });
  if (res?.ok) {
    state.queue = res.queue;
    renderQueue();
  }
}

async function clearHistory() {
  const res = await api({ type: MessageType.CLEAR_HISTORY });
  if (res?.ok) {
    state.history = res.history || [];
    renderHistory();
  }
}

els.addBtn.addEventListener("click", addHandle);
els.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addHandle();
});
els.blockAllBtn.addEventListener("click", blockAll);
els.clearDoneBtn.addEventListener("click", clearDone);
els.clearHistoryBtn.addEventListener("click", clearHistory);

refresh();
