import axios from "axios";
import { HttpsProxyAgent } from "https-proxy-agent";
import { CONFIG } from "../config";
import { isSafeUrl } from "./Netguard";
import { log } from "./Logger";

export interface Threat {
  url: string;
  ts: number;
  type: string;
  status?: number;
  metadata?: Record<string, unknown>;
}

type ThreatHandler = (threat: Threat) => void;

const MAX_THREATS = 1000;

/**
 * GhostGrid -- optional proxied reachability scanner.
 * Detection is based on real HTTP signals (non-2xx status, timeouts),
 * not randomness. Requires a configured proxy list; otherwise scan is a no-op.
 */
export class GhostGrid {
  public threats: Threat[] = [];
  private handlers: ThreatHandler[] = [];

  onThreatDetected(fn: ThreatHandler) {
    this.handlers.push(fn);
  }

  async scan(url: string): Promise<Threat | null> {
    const guard = isSafeUrl(url);
    if (!guard.ok) {
      log.warn("ghostgrid", `scan blocked: ${guard.reason} (${url})`);
      return null;
    }

    const agent =
      CONFIG.PROXY_LIST.length > 0
        ? new HttpsProxyAgent(
            CONFIG.PROXY_LIST[Math.floor(Math.random() * CONFIG.PROXY_LIST.length)]
          )
        : undefined;

    try {
      const res = await axios.get(url, {
        httpsAgent: agent,
        timeout: 3000,
        validateStatus: () => true,
        maxRedirects: 2,
      });
      if (res.status >= 400) {
        return this.record({ url, ts: Date.now(), type: "INFRA_ERROR", status: res.status });
      }
      return null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "unknown";
      return this.record({
        url,
        ts: Date.now(),
        type: "INFRA_UNREACHABLE",
        metadata: { error: msg },
      });
    }
  }

  private record(threat: Threat): Threat {
    this.threats.push(threat);
    if (this.threats.length > MAX_THREATS) this.threats.shift();
    for (const fn of this.handlers) {
      try {
        fn(threat);
      } catch (err) {
        log.error("ghostgrid", "threat handler failed", err);
      }
    }
    return threat;
  }

  addThreat(threat: Threat) {
    this.record(threat);
  }

  getRecent(count = 10): Threat[] {
    const n = Math.min(Math.max(1, Math.trunc(count) || 10), MAX_THREATS);
    return this.threats.slice(-n);
  }
}
