import { Timestamp } from "firebase-admin/firestore";
import { db } from "../config/firebase";
import { parseTelemetry } from "../contract/telemetry";
import { isNewerThanLatest, readDevice } from "../db/devices";
import { writeEvent } from "../db/events";
import { evaluateTelemetry } from "../domain/alarms";

export async function handleTelemetry(deviceId: string, payload: unknown) {
  const parsed = parseTelemetry(payload);
  if (!parsed.ok) {
    console.warn(`[${deviceId}] telemetry rejected:${parsed.reason}`);
    return;
  }

  const telemetry = parsed.data;
  const readingId = `${telemetry.bootId}_${telemetry.sequence}`;
  const sentAt = Timestamp.fromMillis(Date.parse(telemetry.sentAt));

  const deviceRef = db.collection("devices").doc(deviceId);
  const readingRef = deviceRef.collection("readings").doc(readingId);

  const result = await db.runTransaction(async (transaction) => {
    const readingSnapshot = await transaction.get(readingRef);
    if (readingSnapshot.exists) return "duplicate";

    const deviceSnapshot = await transaction.get(deviceRef);
    if (!deviceSnapshot.exists) return "unknown-device";

    const device = readDevice(deviceSnapshot.data());
    if (!device) return "invalid-device-config";

    const receivedAt = Timestamp.now();
    const raw = {
      bootId: telemetry.bootId,
      sequence: telemetry.sequence,
      sentAt,
      receivedAt,
      power: telemetry.power,
      sensors: telemetry.sensors,
    };

    transaction.create(readingRef, { schemaVersion: telemetry.schemaVersion, ...raw });

    // A late (older) message is history only: it must not overwrite latest or raise alarms.
    if (!isNewerThanLatest(device.latest, telemetry, sentAt)) {
      transaction.update(deviceRef, { lastSeenAt: receivedAt, updatedAt: receivedAt });
      return "saved-late";
    }

    const { alarmState, events } = evaluateTelemetry(device.alarmState, telemetry, device);

    transaction.update(deviceRef, {
      latest: raw,
      lastSeenAt: receivedAt,
      alarmState,
      updatedAt: receivedAt,
    });

    for (const event of events) {
      writeEvent(transaction, {
        deviceRef,
        ownerUid: device.ownerUid,
        event,
        occurredAt: sentAt,
        createdAt: receivedAt,
      });
    }

    return events.length ? `saved events=${events.map((e) => e.type).join(",")}` : "saved";
  });

  const log = result.startsWith("saved") ? console.log : console.warn;
  log(`[${deviceId}] telemetry ${readingId} ${result}`);
}
