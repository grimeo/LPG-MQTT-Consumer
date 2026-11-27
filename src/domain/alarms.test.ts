import { describe, expect, test } from "bun:test";
import type { Mq6Status, Telemetry } from "../contract/telemetry";
import { evaluateTelemetry, INITIAL_ALARM_STATE, statusEvent, type AlarmState } from "./alarms";

// 11 kg capacity, 14 kg tare → gross = 14 + 0.11 × percent.
const device = { name: "Kitchen LPG Monitor", capacityKg: 11, tareWeightKg: 14 };
const grossFor = (percent: number) => 14 + (11 * percent) / 100;

function telemetry(grossWeightKg: number, opts: { stable?: boolean; gas?: Mq6Status } = {}): Telemetry {
  return {
    schemaVersion: 1,
    bootId: "boot-test",
    sequence: 1,
    sentAt: "2026-11-27T09:40:00.000Z",
    power: { motherBatteryPercent: 92, childBatteryPercent: 87 },
    sensors: {
      loadCell: { grossWeightKg, rawCounts: 123456, stable: opts.stable ?? true },
      mq6: { rawAdc: 300, status: opts.gas ?? "normal" },
    },
  };
}

/** Feeds readings in order and returns the event types fired by each one. */
function run(readings: Telemetry[], start: AlarmState = INITIAL_ALARM_STATE) {
  let state = start;
  const fired: string[][] = [];
  for (const reading of readings) {
    const result = evaluateTelemetry(state, reading, device);
    state = result.alarmState;
    fired.push(result.events.map((e) => e.type));
  }
  return { state, fired };
}

describe("LPG level alarms", () => {
  test("low fires once and does not repeat", () => {
    const { state, fired } = run([telemetry(grossFor(60)), telemetry(grossFor(18)), telemetry(grossFor(17))]);
    expect(fired).toEqual([[], ["low_lpg"], []]);
    expect(state.lpg).toBe("low");
  });

  test("normal straight to critical fires only critical", () => {
    const { fired } = run([telemetry(grossFor(8))]);
    expect(fired).toEqual([["critical_lpg"]]);
  });

  test("low then critical fires both, once each", () => {
    const { fired } = run([telemetry(grossFor(18)), telemetry(grossFor(9)), telemetry(grossFor(8))]);
    expect(fired).toEqual([["low_lpg"], ["critical_lpg"], []]);
  });

  test("noise around the threshold does not repeat the alarm", () => {
    const { fired } = run([telemetry(grossFor(19.9)), telemetry(grossFor(20.5)), telemetry(grossFor(19.8))]);
    expect(fired).toEqual([["low_lpg"], [], []]);
  });

  test("clears only past the margin, then can fire again", () => {
    const { state, fired } = run([
      telemetry(grossFor(18)),
      telemetry(grossFor(24)), // still low (below 25)
      telemetry(grossFor(100)), // refill → normal, silently
      telemetry(grossFor(18)),
    ]);
    expect(fired).toEqual([["low_lpg"], [], [], ["low_lpg"]]);
    expect(state.lpg).toBe("low");
  });

  test("critical drops back to low at 15%, without an event", () => {
    const { state, fired } = run([telemetry(grossFor(9)), telemetry(grossFor(12)), telemetry(grossFor(16))]);
    expect(fired).toEqual([["critical_lpg"], [], []]);
    expect(state.lpg).toBe("low");
  });

  test("unstable readings are not evaluated", () => {
    const { state, fired } = run([telemetry(grossFor(5), { stable: false })]);
    expect(fired).toEqual([[]]);
    expect(state.lpg).toBe("normal");
  });

  test("an absent cylinder is not treated as empty", () => {
    const { state, fired } = run([telemetry(3)]);
    expect(fired).toEqual([[]]);
    expect(state.lpg).toBe("normal");
  });
});

describe("gas leak alarm", () => {
  test("fires once, clears, and fires again on a new leak", () => {
    const { fired } = run([
      telemetry(grossFor(60), { gas: "alarm" }),
      telemetry(grossFor(60), { gas: "alarm" }),
      telemetry(grossFor(60), { gas: "normal" }),
      telemetry(grossFor(60), { gas: "alarm" }),
    ]);
    expect(fired).toEqual([["gas_leak"], [], [], ["gas_leak"]]);
  });

  test("is evaluated even when the weight is unstable", () => {
    const { fired } = run([telemetry(3, { stable: false, gas: "alarm" })]);
    expect(fired).toEqual([["gas_leak"]]);
  });
});

describe("status events", () => {
  test("only a change creates an event", () => {
    expect(statusEvent("offline", "online", device.name)?.type).toBe("device_online");
    expect(statusEvent("online", "offline", device.name)?.type).toBe("device_offline");
    expect(statusEvent("online", "online", device.name)).toBeNull();
    expect(statusEvent(undefined, "offline", device.name)).toBeNull();
  });
});
