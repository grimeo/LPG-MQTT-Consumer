import { MAX_CLOCK_SKEW_MS, MIN_VALID_SENT_AT_MS } from "../config/thresholds";

// MQTT payload contract v1 — see smart-lpg-data-contract-v1.md.

export const MQ6_STATUSES = ["normal", "warning", "alarm", "fault", "unknown"] as const;
export type Mq6Status = (typeof MQ6_STATUSES)[number];

export type DeviceStatus = "online" | "offline";

export type Telemetry = {
  schemaVersion: 1;
  bootId: string;
  sequence: number;
  sentAt: string;
  power: {
    motherBatteryPercent: number;
    childBatteryPercent: number;
  };
  sensors: {
    loadCell: { grossWeightKg: number; rawCounts: number; stable: boolean };
    mq6: { rawAdc: number; status: Mq6Status };
  };
};

export type StatusMessage = { schemaVersion: 1; status: DeviceStatus };

export type ParseResult<T> = { ok: true; data: T } | { ok: false; reason: string };

const BOOT_ID = /^[A-Za-z0-9-]{1,64}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNumberIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

const isIntegerIn = (value: unknown, min: number, max: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;

/** Validates a telemetry payload and returns only the contract fields. */
export function parseTelemetry(input: unknown, now = Date.now()): ParseResult<Telemetry> {
  if (!isObject(input)) return fail("payload");
  if (input.schemaVersion !== 1) return fail("schemaVersion");

  const { bootId, sequence, sentAt, power, sensors } = input;

  if (typeof bootId !== "string" || !BOOT_ID.test(bootId)) return fail("bootId");
  if (!isIntegerIn(sequence, 0, Number.MAX_SAFE_INTEGER)) return fail("sequence");

  if (typeof sentAt !== "string" || !ISO_UTC.test(sentAt)) return fail("sentAt");
  const sentAtMs = Date.parse(sentAt);
  if (!Number.isFinite(sentAtMs)) return fail("sentAt");
  if (sentAtMs < MIN_VALID_SENT_AT_MS) return fail("sentAt-clock-not-synced");
  if (sentAtMs > now + MAX_CLOCK_SKEW_MS) return fail("sentAt-in-future");

  if (
    !isObject(power) ||
    !isNumberIn(power.motherBatteryPercent, 0, 100) ||
    !isNumberIn(power.childBatteryPercent, 0, 100)
  ) {
    return fail("power");
  }

  const loadCell = isObject(sensors) ? sensors.loadCell : undefined;
  if (
    !isObject(loadCell) ||
    !isNumberIn(loadCell.grossWeightKg, 0, Number.MAX_VALUE) ||
    !isIntegerIn(loadCell.rawCounts, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) ||
    typeof loadCell.stable !== "boolean"
  ) {
    return fail("sensors.loadCell");
  }

  const mq6 = isObject(sensors) ? sensors.mq6 : undefined;
  if (
    !isObject(mq6) ||
    !isIntegerIn(mq6.rawAdc, 0, 4095) ||
    !MQ6_STATUSES.includes(mq6.status as Mq6Status)
  ) {
    return fail("sensors.mq6");
  }

  return {
    ok: true,
    data: {
      schemaVersion: 1,
      bootId,
      sequence,
      sentAt,
      power: {
        motherBatteryPercent: power.motherBatteryPercent,
        childBatteryPercent: power.childBatteryPercent,
      },
      sensors: {
        loadCell: {
          grossWeightKg: loadCell.grossWeightKg,
          rawCounts: loadCell.rawCounts,
          stable: loadCell.stable,
        },
        mq6: { rawAdc: mq6.rawAdc, status: mq6.status as Mq6Status },
      },
    },
  };
}

/** Validates a status (or Last Will) payload. */
export function parseStatus(input: unknown): ParseResult<StatusMessage> {
  if (!isObject(input)) return fail("payload");
  if (input.schemaVersion !== 1) return fail("schemaVersion");
  if (input.status !== "online" && input.status !== "offline") return fail("status");
  return { ok: true, data: { schemaVersion: 1, status: input.status } };
}
