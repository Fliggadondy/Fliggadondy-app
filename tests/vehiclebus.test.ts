import { test, expect } from "bun:test";
import { VehicleBus } from "../src/modules/VehicleBus";

test("OBD parser handles valid and malformed frames without NaN", () => {
  const bus = new VehicleBus();
  // @ts-expect-error access private for test
  bus.parseOBD("41 0C 1A F8");
  expect(Number.isFinite(bus.state.rpm)).toBe(true);
  // @ts-expect-error
  bus.parseOBD("41 05 5A");
  expect(bus.state.temp).toBe(0x5a - 40);
  const before = { ...bus.state };
  // @ts-expect-error malformed
  bus.parseOBD("garbage line");
  // @ts-expect-error short
  bus.parseOBD("41");
  expect(bus.state.rpm).toBe(before.rpm);
  expect(Number.isFinite(bus.state.rpm)).toBe(true);
});
