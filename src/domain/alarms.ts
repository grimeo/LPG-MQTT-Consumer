import type { Connection, GasStatus, LpgLevel, Reading, TiltStatus } from "../contract/payload";

export type EventType =
  | "gas_leak"
  | "scale_tilted"
  | "scale_flat"
  | "lpg_low"
  | "lpg_critical"
  | "lpg_refilled"
  | "device_online"
  | "device_offline";

export type Previous = { gas?: GasStatus; tilt?: TiltStatus; level?: LpgLevel };

export function readingEvents(previous: Previous, reading: Reading): EventType[] {
  const events: EventType[] = [];
  if (reading.gas.status === "alarm" && previous.gas !== "alarm") events.push("gas_leak");

  const tilt = reading.tilt?.status;
  if (tilt === "tilted" && previous.tilt !== "tilted") events.push("scale_tilted");
  if (tilt === "flat" && previous.tilt === "tilted") events.push("scale_flat");

  const level = reading.weight?.level;
  const before = previous.level ?? "normal";
  if (level && level !== before) {
    if (level === "critical") events.push("lpg_critical");
    else if (level === "normal") events.push("lpg_refilled");
    else if (before === "normal") events.push("lpg_low");
  }
  return events;
}

export function connectionEvent(previous: Connection | undefined, next: Connection): EventType | null {
  if ((previous ?? "offline") === next) return null;
  return next === "online" ? "device_online" : "device_offline";
}
