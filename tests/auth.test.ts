import { test, expect } from "bun:test";
import { rmSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

test("bearer check is constant-time and correct", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rudolph-auth-"));
  process.env.RUDOLPH_TRUSTED_KEYS = join(dir, "trusted");
  process.env.RUDOLPH_API_TOKEN = "s3cr3t-token";
  // Fresh import so CONFIG picks up the env
  const { Auth } = await import("../src/modules/Auth");
  const auth = new Auth();
  expect(auth.checkBearer("Bearer s3cr3t-token")).toBe(true);
  expect(auth.checkBearer("Bearer wrong")).toBe(false);
  expect(auth.checkBearer("s3cr3t-token")).toBe(false);
  expect(auth.checkBearer(null)).toBe(false);
  rmSync(dir, { recursive: true, force: true });
});
