import { Database } from "bun:sqlite";
import { sign, verify, generateKeyPairSync, createHash } from "crypto";
import { join } from "path";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "fs";
import { CONFIG } from "../config";
import { log } from "./Logger";

/**
 * RUDOLPH_VFS -- Tamper-evident, append-only audit log.
 *
 * Every record is signed with an Ed25519 node identity key using the
 * one-shot EdDSA API (crypto.sign(null, ...)). Ed25519 is a pure
 * signature scheme and MUST NOT be routed through the streaming
 * createSign/createVerify (hash-then-sign) interface -- doing so throws
 * at runtime. This class is the cryptographic trust anchor for the mesh.
 */
export interface AuditRecord {
  id: number;
  ts: number;
  src: string;
  data: string;
  sig: string;
}

export class RUDOLPH_VFS {
  private db: Database;
  private privateKeyPem: string;
  public publicKey: string;

  constructor() {
    mkdirSync(CONFIG.VFS_PATH, { recursive: true });
    this.db = new Database(join(CONFIG.VFS_PATH, "audit.db"));
    // WAL mode for durability + concurrent reads on an append-only log.
    this.db.run("PRAGMA journal_mode = WAL;");
    this.db.run("PRAGMA synchronous = NORMAL;");
    this.db.run(
      `CREATE TABLE IF NOT EXISTS logs (
        id   INTEGER PRIMARY KEY AUTOINCREMENT,
        ts   INTEGER NOT NULL,
        src  TEXT    NOT NULL,
        data TEXT    NOT NULL,
        sig  TEXT    NOT NULL
      );`
    );
    this.db.run("CREATE INDEX IF NOT EXISTS idx_logs_ts ON logs(ts);");

    const pubPath = CONFIG.IDENTITY_PATH + ".pub";

    if (existsSync(CONFIG.IDENTITY_PATH) && existsSync(pubPath)) {
      this.privateKeyPem = readFileSync(CONFIG.IDENTITY_PATH, "utf8");
      this.publicKey = readFileSync(pubPath, "utf8");
    } else {
      const { privateKey, publicKey } = generateKeyPairSync("ed25519");
      this.privateKeyPem = privateKey
        .export({ type: "pkcs8", format: "pem" })
        .toString();
      this.publicKey = publicKey
        .export({ type: "spki", format: "pem" })
        .toString();
      writeFileSync(CONFIG.IDENTITY_PATH, this.privateKeyPem, { mode: 0o600 });
      writeFileSync(pubPath, this.publicKey, { mode: 0o644 });
      log.info("vfs", "Generated new Ed25519 node identity.");
    }
  }

  /** A short, stable fingerprint of this node's public key (SHA-256, hex). */
  fingerprint(): string {
    return createHash("sha256").update(this.publicKey).digest("hex").slice(0, 16);
  }

  /** Append a signed record to the audit log. Never throws to callers. */
  seal(src: string, data: object): void {
    try {
      const ts = Date.now();
      const payload = JSON.stringify({ ts, src, data });
      const sig = this.sign(payload);
      this.db.run(
        `INSERT INTO logs (ts, src, data, sig) VALUES (?, ?, ?, ?)`,
        [ts, src, payload, sig]
      );
    } catch (err) {
      log.error("vfs", "Failed to seal audit record", err);
    }
  }

  /** Sign a payload with the Ed25519 node key. Returns hex signature. */
  sign(payload: string): string {
    return sign(null, Buffer.from(payload), this.privateKeyPem).toString("hex");
  }

  /**
   * Verify a hex signature against a payload.
   * @param remotePubKey PEM public key of the signer. If omitted, uses this node's key.
   */
  verify(sigHex: string, payload: string, remotePubKey?: string): boolean {
    try {
      return verify(
        null,
        Buffer.from(payload),
        remotePubKey ?? this.publicKey,
        Buffer.from(sigHex, "hex")
      );
    } catch {
      return false;
    }
  }

  queryLogs(limit = 50): AuditRecord[] {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit) || 50), 1000);
    return this.db
      .query(`SELECT * FROM logs ORDER BY ts DESC LIMIT ?`)
      .all(safeLimit) as AuditRecord[];
  }

  /** Walk the log and confirm every record's signature is intact. */
  integrityCheck(): { total: number; valid: number; tampered: number[] } {
    const rows = this.db
      .query(`SELECT * FROM logs ORDER BY id ASC`)
      .all() as AuditRecord[];
    const tampered: number[] = [];
    for (const r of rows) {
      if (!this.verify(r.sig, r.data)) tampered.push(r.id);
    }
    return { total: rows.length, valid: rows.length - tampered.length, tampered };
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* already closed */
    }
  }
}
