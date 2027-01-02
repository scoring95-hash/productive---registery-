// MCP session ids are echoed back in the Mcp-Session-Id response
// header. Only echo a bounded, header-safe inbound value; anything
// else (oversized, whitespace/control characters, non-string) gets a
// freshly minted UUID so a client cannot reflect arbitrary header
// content through the initialize response.
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * @param {unknown} raw inbound `mcp-session-id` header value
 * @param {() => string} [mint] id generator for invalid/absent values
 * @returns {string} a safe session id to echo
 */
export function sanitizeMcpSessionId(raw, mint = () => globalThis.crypto.randomUUID()) {
  return typeof raw === 'string' && SESSION_ID_PATTERN.test(raw) ? raw : mint();
}
