
import { db } from "../config/firebase";
import { Timestamp } from "firebase-admin/firestore";

type Telemetry = {
  schemaVersion: number;
  messageId: string;
  bootId: string;
  sequence: number;
  sentAt: string;
  device: {
    firmwareVersion: string;
    uptimeSeconds: number;
    publishIntervalSeconds: number;
    wifiRssiDbm: number | null;
  };
  power: {
    motherBatteryPercent: number;
    childBatteryPercent: number;
  };
  sensors: {
    loadCell: {
      grossWeightKg: number;
      rawCounts: number;
      stable: boolean;
    };
    mq6: {
      rawAdc: number;
      status: "normal" | "warning" | "alarm" | "fault" | "unknown";
    };
  };
};

function validateTelemetry(data: any): data is Telemetry {
  if (!data || typeof data !== "object") return false;

  if (
    data.schemaVersion !== 1 ||
    typeof data.messageId !== "string" ||
    !data.messageId.trim() ||
    data.messageId.includes("/") ||
    data.messageId.length > 150 ||
    typeof data.bootId !== "string" ||
    !data.bootId.trim() ||
    !Number.isInteger(data.sequence) ||
    data.sequence < 0
  ) return false;

  if (
    typeof data.sentAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T/.test(data.sentAt) ||
    !/(Z|[+-]\d{2}:\d{2})$/.test(data.sentAt) ||
    !Number.isFinite(Date.parse(data.sentAt))
  ) return false;

  if (
    !data.device ||
    typeof data.device.firmwareVersion !== "string" ||
    !Number.isFinite(data.device.uptimeSeconds) ||
    data.device.uptimeSeconds < 0 ||
    !Number.isInteger(data.device.publishIntervalSeconds) ||
    data.device.publishIntervalSeconds <= 0 ||
    !(
      data.device.wifiRssiDbm === null ||
      (Number.isFinite(data.device.wifiRssiDbm) &&
        data.device.wifiRssiDbm <= 0)
    )
  ) return false;

  if (
    !data.power ||
    !Number.isFinite(data.power.motherBatteryPercent) ||
    !Number.isFinite(data.power.childBatteryPercent) ||
    data.power.motherBatteryPercent < 0 ||
    data.power.motherBatteryPercent > 100 ||
    data.power.childBatteryPercent < 0 ||
    data.power.childBatteryPercent > 100
  ) return false;

  const loadCell = data.sensors?.loadCell;
  const mq6 = data.sensors?.mq6;

  if (
    !loadCell ||
    !Number.isFinite(loadCell.grossWeightKg) ||
    loadCell.grossWeightKg < 0 ||
    !Number.isFinite(loadCell.rawCounts) ||
    typeof loadCell.stable !== "boolean"
  ) return false;

  if (
    !mq6 ||
    !Number.isInteger(mq6.rawAdc) ||
    mq6.rawAdc < 0 ||
    !["normal", "warning", "alarm", "fault", "unknown"].includes(mq6.status)
  ) return false;

  return true;
}

export async function handleTelemetry(
  deviceId: string,
  payload: string
) {
  let data: unknown;

  try {
    data = JSON.parse(payload);
  } catch {
    console.error(`[${deviceId}] Invalid telemetry JSON.`);
    return;
  }

  if (!validateTelemetry(data)) {
    console.error(`[${deviceId}] Invalid telemetry payload.`);
    return;
  }

  const deviceRef = db.collection("devices").doc(deviceId);
  const readingRef = deviceRef.collection("readings").doc(data.messageId);

  const receivedAt = Timestamp.now();
  const sentAt = Timestamp.fromDate(new Date(data.sentAt));

  try {
    const result = await db.runTransaction(async (transaction) => {
      const readingSnapshot = await transaction.get(readingRef);

      if (readingSnapshot.exists) {
        return "duplicate";
      }

      const deviceSnapshot = await transaction.get(deviceRef);

      if (!deviceSnapshot.exists) {
        return "unknown-device";
      }

      const device = deviceSnapshot.data()!;

      if (
        typeof device.currentCylinderId !== "string" ||
        !device.currentCylinderId
      ) {
        return "missing-cylinder";
      }

      const cylinderRef = deviceRef
        .collection("cylinders")
        .doc(device.currentCylinderId);

      const cylinderSnapshot = await transaction.get(cylinderRef);

      if (!cylinderSnapshot.exists) {
        return "missing-cylinder";
      }

      const cylinder = cylinderSnapshot.data()!;

      if (
        cylinder.status !== "active" ||
        !Number.isFinite(cylinder.capacityKg) ||
        cylinder.capacityKg <= 0 ||
        !Number.isFinite(cylinder.tareWeightKg) ||
        cylinder.tareWeightKg < 0
      ) {
        return "invalid-cylinder";
      }

      const grossWeightKg = data.sensors.loadCell.grossWeightKg;

      const netLpgKg = Math.max(
        0,
        grossWeightKg - cylinder.tareWeightKg
      );

      const remainingPercent = Math.min(
        100,
        Math.max(0, (netLpgKg / cylinder.capacityKg) * 100)
      );

      const latest = device.latestReading;

      const isNewer =
        !latest ||
        !latest.sentAt ||
        (
          latest.bootId === data.bootId
            ? data.sequence > latest.sequence
            : sentAt.toMillis() > latest.sentAt.toMillis()
        );

      transaction.create(readingRef, {
        messageId: data.messageId,
        cylinderId: device.currentCylinderId,
        bootId: data.bootId,
        sequence: data.sequence,
        sentAt,
        receivedAt,
        grossWeightKg,
        netLpgKg,
        remainingPercent,
        sensors: data.sensors,
        power: data.power,
      });

      const deviceUpdate: Record<string, unknown> = {
        lastSeenAt: receivedAt,
        updatedAt: receivedAt,
      };

      if (isNewer) {
        deviceUpdate.firmwareVersion = data.device.firmwareVersion;
        deviceUpdate.uptimeSeconds = data.device.uptimeSeconds;
        deviceUpdate.publishIntervalSeconds =
          data.device.publishIntervalSeconds;
        deviceUpdate.wifiRssiDbm = data.device.wifiRssiDbm;
        deviceUpdate.motherBatteryPercent =
          data.power.motherBatteryPercent;
        deviceUpdate.childBatteryPercent =
          data.power.childBatteryPercent;
        deviceUpdate.lastReadingAt = receivedAt;
        deviceUpdate.latestReading = {
          messageId: data.messageId,
          cylinderId: device.currentCylinderId,
          bootId: data.bootId,
          sequence: data.sequence,
          sentAt,
          grossWeightKg,
          netLpgKg,
          remainingPercent,
          sensors: data.sensors,
          power: data.power,
          receivedAt,
        };
      }

      transaction.update(deviceRef, deviceUpdate);

      return isNewer ? "saved" : "saved-stale";
    });

    console.log(`[${deviceId}] Telemetry: ${result}`);
  } catch (error) {
    console.error(`[${deviceId}] Telemetry processing failed:`, error);
  }
}
