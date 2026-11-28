/**
 * Platform adapter interface (documentation + helpers).
 * Each platform should expose:
 *   id, name, matches(url), extractUserFromNode(node), blockUser({ userId, handle }), getOwnHandle()
 */

export function createResult({ ok = false, fatal = false, rateLimited = false, message = "", reset = 0 } = {}) {
  return { ok, fatal, rateLimited, message, reset };
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
