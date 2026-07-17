import { CONFIG } from "../config";

/**
 * Netguard -- SSRF protection. Blocks requests to loopback, link-local,
 * and RFC1918 private ranges unless explicitly allowed via config.
 */
const PRIVATE_V4 = [
  /^127\./,
  /^10\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\./,
];

export function isSafeUrl(raw: string): { ok: boolean; reason?: string } {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid URL" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, reason: `blocked protocol ${u.protocol}` };
  }
  if (CONFIG.ALLOW_PRIVATE_FETCH) return { ok: true };

  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host === "::1" || host.endsWith(".local")) {
    return { ok: false, reason: "loopback/local host blocked" };
  }
  if (PRIVATE_V4.some((re) => re.test(host))) {
    return { ok: false, reason: "private IP range blocked" };
  }
  return { ok: true };
}
