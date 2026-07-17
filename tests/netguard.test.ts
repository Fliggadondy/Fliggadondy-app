import { test, expect } from "bun:test";
import { isSafeUrl } from "../src/modules/Netguard";

test("blocks loopback and private ranges", () => {
  expect(isSafeUrl("http://localhost/x").ok).toBe(false);
  expect(isSafeUrl("http://127.0.0.1/x").ok).toBe(false);
  expect(isSafeUrl("http://10.0.0.5/x").ok).toBe(false);
  expect(isSafeUrl("http://192.168.1.1/x").ok).toBe(false);
  expect(isSafeUrl("http://169.254.1.1/x").ok).toBe(false);
  expect(isSafeUrl("http://172.16.0.1/x").ok).toBe(false);
});

test("blocks non-http protocols", () => {
  expect(isSafeUrl("file:///etc/passwd").ok).toBe(false);
  expect(isSafeUrl("ftp://example.com").ok).toBe(false);
  expect(isSafeUrl("not a url").ok).toBe(false);
});

test("allows public https URLs", () => {
  expect(isSafeUrl("https://example.com/path").ok).toBe(true);
  expect(isSafeUrl("http://93.184.216.34/").ok).toBe(true);
});
