import { describe, expect, test } from "bun:test";
import { parseConnection, parseReading, type Reading } from "./payload";

const now = Date.parse("2026-12-08T13:00:00.000Z");
const sentAt = "2026-12-08T12:59:00.123Z";
const full: Reading = {
  sentAt,
  weight: { totalKg: 0.312 },
  gas: { status: "normal" },
  tilt: { angleDeg: 2.1, status: "flat" },
};

const reasonFor = (input: unknown) => {
  const result = parseReading(input, now);
  return result.ok ? "ok" : result.reason;
};

describe("parseReading", () => {
  test("keeps only the contract fields", () => {
    const result = parseReading({ ...full, extra: 1, gas: { status: "normal", raw: 5 } }, now);
    expect(result).toEqual({ ok: true, data: full });
  });

  test("omits absent groups instead of setting them to undefined", () => {
    const result = parseReading({ sentAt, gas: { status: "alarm" } }, now);
    if (!result.ok) throw new Error(result.reason);
    expect("weight" in result.data).toBe(false);
    expect("tilt" in result.data).toBe(false);
  });

  test("sentAt must include milliseconds", () => {
    expect(reasonFor({ ...full, sentAt: "2026-12-08T13:00:00Z" })).toBe("sentAt");
  });

  test("sentAt before 2024 means the clock is not synced", () => {
    expect(reasonFor({ ...full, sentAt: "2023-12-31T23:59:59.999Z" })).toBe("sentAt-clock-not-synced");
  });

  test("sentAt more than 5 minutes ahead is rejected", () => {
    const ahead = new Date(now + 5 * 60_000 + 1).toISOString();
    expect(reasonFor({ ...full, sentAt: ahead })).toBe("sentAt-in-future");
  });

  test("a present weight group must be complete and non-negative", () => {
    for (const weight of [{}, { totalKg: -0.001 }, { totalKg: "1" }]) {
      expect(reasonFor({ ...full, weight })).toBe("weight");
    }
  });

  test("gas is required and limited to the mother's statuses", () => {
    const { gas: _, ...noGas } = full;
    expect(reasonFor(noGas)).toBe("gas");
    expect(reasonFor({ ...full, gas: { status: "warning" } })).toBe("gas");
  });

  test("a present tilt group must be complete and in range", () => {
    for (const tilt of [{ status: "flat" }, { angleDeg: 181, status: "flat" }, { angleDeg: 1, status: "upright" }]) {
      expect(reasonFor({ ...full, tilt })).toBe("tilt");
    }
  });

  test("anything but an object is rejected", () => {
    for (const input of [null, [], "x"]) expect(reasonFor(input)).toBe("payload");
  });
});

describe("parseConnection", () => {
  test("accepts online and offline", () => {
    expect(parseConnection({ connection: "online" })).toEqual({ ok: true, data: "online" });
    expect(parseConnection({ connection: "offline" })).toEqual({ ok: true, data: "offline" });
  });

  test("rejects the old status shape", () => {
    expect(parseConnection({ status: "online" })).toEqual({ ok: false, reason: "connection" });
  });
});
