import { describe, expect, test } from "bun:test";
import type { GasStatus, Reading, TiltStatus } from "../contract/payload";
import { connectionEvent, readingEvents, type EventType, type Previous } from "./alarms";

function reading(gas: GasStatus, tilt?: TiltStatus): Reading {
  return {
    sentAt: "2026-12-08T13:00:00.000Z",
    weight: { totalKg: 0.3 },
    gas: { status: gas },
    ...(tilt && { tilt: { angleDeg: tilt === "tilted" ? 35 : 1.5, status: tilt } }),
  };
}

/** Feeds readings in order and returns the events each one fired. */
function run(readings: Reading[]): EventType[][] {
  let previous: Previous = {};
  return readings.map((next) => {
    const events = readingEvents(previous, next);
    previous = { gas: next.gas.status, tilt: next.tilt?.status };
    return events;
  });
}

describe("gas", () => {
  test("a leak fires once per start", () => {
    const fired = run([reading("alarm"), reading("alarm"), reading("normal"), reading("alarm")]);
    expect(fired).toEqual([["gas_leak"], [], [], ["gas_leak"]]);
  });

  test("unknown in between makes the next alarm a new event", () => {
    const fired = run([reading("alarm"), reading("unknown"), reading("alarm")]);
    expect(fired).toEqual([["gas_leak"], [], ["gas_leak"]]);
  });
});

describe("tilt", () => {
  test("logs both directions", () => {
    const fired = run([
      reading("normal", "flat"),
      reading("normal", "tilted"),
      reading("normal", "tilted"),
      reading("normal", "flat"),
    ]);
    expect(fired).toEqual([[], ["scale_tilted"], [], ["scale_flat"]]);
  });

  test("a missing tilt in between makes the next tilt a new event", () => {
    const fired = run([reading("normal", "tilted"), reading("normal"), reading("normal", "tilted")]);
    expect(fired).toEqual([["scale_tilted"], [], ["scale_tilted"]]);
  });

  test("a first reading that is flat and normal is silent", () => {
    expect(run([reading("normal", "flat")])).toEqual([[]]);
  });
});

test("gas and tilt in one reading fire gas first", () => {
  expect(run([reading("alarm", "tilted")])).toEqual([["gas_leak", "scale_tilted"]]);
});

test("a level after a reading without one fires nothing", () => {
  const putBack: Reading = { sentAt: "2026-12-08T13:00:00.000Z", weight: { totalKg: 0.008, level: "low" }, gas: { status: "normal" } };
  expect(readingEvents({}, putBack)).toEqual([]);
  expect(readingEvents({ level: "normal" }, putBack)).toEqual(["lpg_low"]);
});

describe("connection", () => {
  test("only a change creates an event", () => {
    expect(connectionEvent("offline", "online")).toBe("device_online");
    expect(connectionEvent("online", "offline")).toBe("device_offline");
    expect(connectionEvent("online", "online")).toBeNull();
  });

  test("a device never seen counts as offline", () => {
    expect(connectionEvent(undefined, "offline")).toBeNull();
    expect(connectionEvent(undefined, "online")).toBe("device_online");
  });
});
