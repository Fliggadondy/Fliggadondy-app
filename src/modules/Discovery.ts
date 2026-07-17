import type { RudolphMesh } from "./Mesh";
import { CONFIG } from "../config";
import { log } from "./Logger";

const SERVICE_TYPE = "rudolph";

export class Discovery {
  private bonjour: any = null;
  private browser: any = null;
  private knownPeers = new Set<string>();

  constructor(private mesh: RudolphMesh) {}

  async start(nodeId: string) {
    try {
      const BonjourModule = await import("bonjour-service");
      const Bonjour = (BonjourModule as any).default ?? (BonjourModule as any).Bonjour;
      this.bonjour = new Bonjour();

      this.bonjour.publish({
        name: `rudolph-${nodeId}`,
        type: SERVICE_TYPE,
        port: CONFIG.P2P_PORT,
      });

      this.browser = this.bonjour.find({ type: SERVICE_TYPE }, (svc: any) => this.onFound(svc));
      log.info("discovery", `Advertising _${SERVICE_TYPE}._tcp :${CONFIG.P2P_PORT}`);
    } catch {
      log.warn("discovery", "mDNS unavailable - manual peering only.");
    }
  }

  private onFound(svc: any) {
    const addr = svc.addresses?.[0] ?? svc.host;
    if (!addr) return;
    const key = `${addr}:${svc.port}`;
    if (this.knownPeers.has(key)) return;
    this.knownPeers.add(key);
    log.info("discovery", `Found peer: ${svc.name} @ ${addr}`);
    this.mesh.connect(addr);
  }

  stop() {
    try {
      this.browser?.stop();
      this.bonjour?.unpublishAll();
      this.bonjour?.destroy();
    } catch {
      /* already stopped */
    }
  }
}
