import type { DocumentData, Timestamp } from "firebase-admin/firestore";
import type { DeviceStatus, Telemetry } from "../contract/telemetry";
import { INITIAL_ALARM_STATE, type AlarmState, type LpgLevel } from "../domain/alarms";

/** The parts of devices/{deviceId} the worker relies on. */
export type DeviceDoc = {
  ownerUid: string;
  name: string;
  capacityKg: number;
  tareWeightKg: number;
  status: DeviceStatus | undefined;
  latest: { bootId: string; sequence: number; sentAt: Timestamp } | null;
  alarmState: AlarmState;
};

const LPG_LEVELS: LpgLevel[] = ["normal", "low", "critical"];

/** Reads a device document, or returns null when its configuration is unusable. */
export function readDevice(data: DocumentData | undefined): DeviceDoc | null {
  if (
    !data ||
    typeof data.ownerUid !== "string" ||
    !data.ownerUid ||
    typeof data.name !== "string" ||
    !Number.isFinite(data.capacityKg) ||
    data.capacityKg <= 0 ||
    !Number.isFinite(data.tareWeightKg) ||
    data.tareWeightKg < 0
  ) {
    return null;
  }

  const alarm = data.alarmState;
  const alarmState: AlarmState =
    alarm && LPG_LEVELS.includes(alarm.lpg) && typeof alarm.gasLeak === "boolean"
      ? { lpg: alarm.lpg, gasLeak: alarm.gasLeak }
      : INITIAL_ALARM_STATE;

  return {
    ownerUid: data.ownerUid,
    name: data.name,
    capacityKg: data.capacityKg,
    tareWeightKg: data.tareWeightKg,
    status: data.status === "online" || data.status === "offline" ? data.status : undefined,
    latest: data.latest ?? null,
    alarmState,
  };
}

/** Same boot: higher sequence wins. New boot: later sentAt wins. */
export function isNewerThanLatest(
  latest: DeviceDoc["latest"],
  telemetry: Telemetry,
  sentAt: Timestamp,
): boolean {
  if (!latest) return true;
  if (latest.bootId === telemetry.bootId) return telemetry.sequence > latest.sequence;
  return sentAt.toMillis() > latest.sentAt.toMillis();
}
