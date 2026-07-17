import { WebSocketServer, WebSocket } from "ws";
import { CONFIG } from "../config";
import { log } from "./Logger";
import type { RUDOLPH_VFS } from "./VFS";
import type { Auth } from "./Auth";

interface MeshEnvelope {
  type: string;
  metadata: unknown;
  node: string; // signer's PEM public key
  nonce: string;
  ts: number;
}

interface MeshPacket {
  payload: string; // JSON string of MeshEnvelope
  sig: string; // hex Ed25519 signature over payload
}

const MAX_PACKET_BYTES = 32 * 1024;
const NONCE_TTL_MS = 5 * 60 * 1000;

/**
 * RudolphMesh -- authenticated P2P WebSocket fabric between fleet nodes.
 *
 * Security model:
 *  - Every packet is Ed25519-signed by the sender's node key.
 *  - The signer's key must be in the fleet allow-list (Auth.isTrustedPeer);
 *    self-signed unknown keys are rejected. This closes the "trust the key
 *    inside the packet" forgery.
 *  - A nonce cache rejects replays.
 */
export class RudolphMesh {
  private server: WebSocketServer;
  private peers: Map<string, WebSocket> = new Map();
  private seenNonces: Map<string, number> = new Map();
  private reconnectTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();

  constructor(private vfs: RUDOLPH_VFS, private auth: Auth) {
    this.server = new WebSocketServer({ port: CONFIG.P2P_PORT, maxPayload: MAX_PACKET_BYTES });
    this.server.on("connection", (ws, req) => {
      const addr = req.socket.remoteAddress ?? "unknown";
      this.registerPeer(addr, ws);
    });
    this.server.on("error", (err) => log.error("mesh", "server error", err));
    log.info("mesh", `Listening on :${CONFIG.P2P_PORT}`);
    // Periodically prune expired nonces.
    setInterval(() => this.pruneNonces(), NONCE_TTL_MS).unref?.();
  }

  connect(address: string) {
    if (this.peers.has(address)) return;
    const ws = new WebSocket(`ws://${address}:${CONFIG.P2P_PORT}`, { maxPayload: MAX_PACKET_BYTES });
    ws.on("open", () => {
      this.registerPeer(address, ws);
      log.info("mesh", `Connected -> ${address}`);
    });
    ws.on("error", (err) => log.debug("mesh", `peer ${address} error`, err.message));
  }

  private registerPeer(addr: string, ws: WebSocket) {
    this.peers.set(addr, ws);
    log.info("mesh", `Peer linked: ${addr} (fleet size: ${this.peers.size})`);
    ws.on("message", (raw) => this.handlePacket(raw.toString(), addr));
    ws.on("close", () => {
      this.peers.delete(addr);
      log.info("mesh", `Peer dropped: ${addr}`);
    });
  }

  private handlePacket(raw: string, addr: string) {
    if (raw.length > MAX_PACKET_BYTES) {
      log.warn("mesh", `Oversized packet from ${addr} dropped.`);
      return;
    }
    let packet: MeshPacket;
    let env: MeshEnvelope;
    try {
      packet = JSON.parse(raw);
      env = JSON.parse(packet.payload);
    } catch (err) {
      log.warn("mesh", `Malformed packet from ${addr}`, err instanceof Error ? err.message : err);
      return;
    }

    if (!env || typeof env.node !== "string" || typeof env.type !== "string") {
      log.warn("mesh", `Invalid envelope from ${addr} dropped.`);
      return;
    }

    // 1. Signer must be a trusted fleet key.
    if (!this.auth.isTrustedPeer(env.node)) {
      log.warn("mesh", `Untrusted signer from ${addr} dropped.`);
      return;
    }
    // 2. Signature must verify against that key.
    if (!this.vfs.verify(packet.sig, packet.payload, env.node)) {
      log.warn("mesh", `Signature verification FAILED from ${addr} - dropped.`);
      return;
    }
    // 3. Replay protection.
    if (!env.nonce || this.seenNonces.has(env.nonce)) {
      log.warn("mesh", `Replayed/missing nonce from ${addr} dropped.`);
      return;
    }
    if (Math.abs(Date.now() - env.ts) > NONCE_TTL_MS) {
      log.warn("mesh", `Stale packet from ${addr} dropped.`);
      return;
    }
    this.seenNonces.set(env.nonce, Date.now());

    this.vfs.seal("PEER_MSG", { type: env.type, metadata: env.metadata, from: addr });
    log.info("mesh", `Verified ${env.type} from trusted peer ${addr}`);
  }

  broadcast(type: string, metadata: object) {
    const env: MeshEnvelope = {
      type,
      metadata,
      node: this.vfs.publicKey,
      nonce: crypto.randomUUID(),
      ts: Date.now(),
    };
    const payload = JSON.stringify(env);
    const sig = this.vfs.sign(payload);
    const packet = JSON.stringify({ payload, sig } satisfies MeshPacket);

    let sent = 0;
    this.peers.forEach((peer) => {
      if (peer.readyState === WebSocket.OPEN) {
        peer.send(packet);
        sent++;
      }
    });
    if (sent > 0) log.info("mesh", `Broadcast "${type}" -> ${sent} peer(s)`);
  }

  private pruneNonces() {
    const cutoff = Date.now() - NONCE_TTL_MS;
    for (const [n, t] of this.seenNonces) if (t < cutoff) this.seenNonces.delete(n);
  }

  getPeerCount(): number {
    return this.peers.size;
  }

  shutdown() {
    for (const t of this.reconnectTimers.values()) clearTimeout(t);
    this.peers.forEach((ws) => ws.close());
    this.server.close();
  }
}
