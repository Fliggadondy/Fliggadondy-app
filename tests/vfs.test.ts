import { test, expect, beforeAll, afterAll } from "bun:test";
import { rmSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "rudolph-vfs-"));
  process.env.RUDOLPH_VFS_PATH = join(dir, "vfs");
  process.env.RUDOLPH_IDENTITY_PATH = join(dir, "id");
  process.env.RUDOLPH_TRUSTED_KEYS = join(dir, "trusted");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("VFS signs and verifies with Ed25519 (one-shot API)", async () => {
  const { RUDOLPH_VFS } = await import("../src/modules/VFS");
  const vfs = new RUDOLPH_VFS();
  const payload = JSON.stringify({ hello: "world" });
  const sig = vfs.sign(payload);
  expect(typeof sig).toBe("string");
  expect(sig.length).toBeGreaterThan(0);
  expect(vfs.verify(sig, payload)).toBe(true);
  expect(vfs.verify(sig, payload + "tampered")).toBe(false);
  vfs.close();
});

test("VFS seal persists and integrityCheck passes", async () => {
  const { RUDOLPH_VFS } = await import("../src/modules/VFS");
  const vfs = new RUDOLPH_VFS();
  vfs.seal("TEST", { a: 1 });
  vfs.seal("TEST", { b: 2 });
  const logs = vfs.queryLogs(10);
  expect(logs.length).toBeGreaterThanOrEqual(2);
  const check = vfs.integrityCheck();
  expect(check.tampered.length).toBe(0);
  expect(check.valid).toBe(check.total);
  vfs.close();
});
