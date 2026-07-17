import { timingSafeEqual } from "crypto";
import { readFileSync, existsSync, writeFileSync } from "fs";
import { CONFIG } from "../config";
import { log } from "./Logger";

/**
 * Auth -- API bearer-token gate + fleet trust anchor.
 *
 * 1. API requests to mutating endpoints must present a bearer token that
 *    matches RUDOLPH_API_TOKEN. Comparison is constant-time.
 * 2. The mesh trusts a peer only if its public key is present in the
 *    fleet allow-list (CONFIG.TRUSTED_KEYS_PATH, one PEM per record,
 *    separated by a blank line). This prevents self-signed forgeries.
 */
export class Auth {
  private token: string;
  private trustedKeys: Set<string> = new Set();

  constructor() {
    this.token = CONFIG.API_TOKEN;
    if (!this.token) {
      log.warn(
        "auth",
        "RUDOLPH_API_TOKEN is not set - mutating API endpoints will reject all requests. Set it to enable them."
      );
    }
    this.loadTrustedKeys();
  }

  private loadTrustedKeys() {
    if (!existsSync(CONFIG.TRUSTED_KEYS_PATH)) return;
    try {
      const raw = readFileSync(CONFIG.TRUSTED_KEYS_PATH, "utf8");
      const keys = raw
        .split(/\n\s*\n/)
        .map((k) => k.trim())
        .filter((k) => k.includes("BEGIN PUBLIC KEY"));
      for (const k of keys) this.trustedKeys.add(this.normalize(k));
      log.info("auth", `Loaded ${this.trustedKeys.size} trusted fleet key(s).`);
    } catch (err) {
      log.error("auth", "Failed to load trusted keys", err);
    }
  }

  private normalize(pem: string): string {
    return pem.replace(/\s+/g, "");
  }

  /** Register this node's own key as trusted and persist it. */
  trustSelf(publicKey: string) {
    const norm = this.normalize(publicKey);
    if (this.trustedKeys.has(norm)) return;
    this.trustedKeys.add(norm);
    try {
      const existing = existsSync(CONFIG.TRUSTED_KEYS_PATH)
        ? readFileSync(CONFIG.TRUSTED_KEYS_PATH, "utf8").trimEnd() + "\n\n"
        : "";
      writeFileSync(CONFIG.TRUSTED_KEYS_PATH, existing + publicKey.trim() + "\n");
    } catch (err) {
      log.error("auth", "Failed to persist self key", err);
    }
  }

  isTrustedPeer(publicKey: string | undefined): boolean {
    if (!publicKey) return false;
    // If no allow-list is configured, fail closed unless explicitly opted out.
    if (this.trustedKeys.size === 0) return CONFIG.MESH_OPEN;
    return this.trustedKeys.has(this.normalize(publicKey));
  }

  /** Constant-time bearer-token check. Returns true when authorized. */
  checkBearer(authHeader: string | null): boolean {
    if (!this.token) return false;
    if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
    const provided = authHeader.slice("Bearer ".length);
    const a = Buffer.from(provided);
    const b = Buffer.from(this.token);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}
