import { Timestamp } from "firebase-admin/firestore";
import { db } from "../config/firebase";
import { parseStatus } from "../contract/telemetry";
import { readDevice } from "../db/devices";
import { writeEvent } from "../db/events";
import { statusEvent } from "../domain/alarms";

export async function handleStatus(deviceId: string, payload: unknown) {
  const parsed = parseStatus(payload);
  if (!parsed.ok) {
    console.warn(`[${deviceId}] status rejected:${parsed.reason}`);
    return;
  }

  const next = parsed.data.status;
  const deviceRef = db.collection("devices").doc(deviceId);

  const result = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(deviceRef);
    if (!snapshot.exists) return "unknown-device";

    const device = readDevice(snapshot.data());
    if (!device) return "invalid-device-config";

    const now = Timestamp.now();
    const update: Record<string, unknown> = { status: next, updatedAt: now };
    if (next === "online") update.lastSeenAt = now;
    transaction.update(deviceRef, update);

    // Retained messages are redelivered on every worker restart; only a real change creates an event.
    const event = statusEvent(device.status, next, device.name);
    if (!event) return `${next} unchanged`;

    writeEvent(transaction, {
      deviceRef,
      ownerUid: device.ownerUid,
      event,
      occurredAt: now,
      createdAt: now,
    });
    return `${next} events=${event.type}`;
  });

  const log = result.startsWith("online") || result.startsWith("offline") ? console.log : console.warn;
  log(`[${deviceId}] status ${result}`);
}
