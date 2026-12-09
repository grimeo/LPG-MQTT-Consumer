import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { db } from "../config/firebase";
import { logger } from "../logger";
import { parseReading } from "../contract/payload";
import { readingEvents } from "../domain/alarms";
import { weightValues } from "../domain/values";

export async function handleTelemetry(deviceId: string, payload: unknown) {
  const parsed = parseReading(payload);
  if (!parsed.ok) {
    logger.warn("telemetry rejected", { deviceId, reason: parsed.reason });
    return;
  }

  const { sentAt, weight, ...rest } = parsed.data;
  const values = weight ? { ...rest, weight: weightValues(weight) } : rest;
  const sentAtTime = Timestamp.fromMillis(Date.parse(sentAt));
  const deviceRef = db.collection("devices").doc(deviceId);
  const readingRef = deviceRef.collection("readings").doc(sentAt);

  const { result, registered } = await db.runTransaction(async (transaction) => {
    const [reading, device] = await transaction.getAll(readingRef, deviceRef);
    if (reading?.exists) return { result: "duplicate", registered: false };
    const registered = !device?.exists;

    transaction.create(readingRef, { ...values, receivedAt: FieldValue.serverTimestamp() });

    // A late (older) reading is history only: it must not replace latest or fire events.
    const latest = device?.get("latest");
    if (latest && sentAtTime.toMillis() <= latest.sentAt.toMillis()) return { result: "saved-late", registered };

    const previous = { gas: latest?.gas?.status, tilt: latest?.tilt?.status, level: latest?.weight?.level };
    const events = readingEvents(previous, parsed.data);
    const fields = { latest: { sentAt: sentAtTime, ...values }, updatedAt: FieldValue.serverTimestamp() };
    if (registered) transaction.create(deviceRef, fields);
    else transaction.update(deviceRef, fields);
    for (const type of events) {
      transaction.create(deviceRef.collection("events").doc(), { type, occurredAt: sentAtTime, read: false });
    }
    return { result: events.length ? `saved events=${events.join(",")}` : "saved", registered };
  });

  if (registered) {
    logger.info("device registered", { deviceId, hint: `no owner yet: claim it in the dashboard, or bun run seed ${deviceId} <ownerUid>` });
  }
  logger.log(result.startsWith("saved") ? "info" : "warn", "telemetry", { deviceId, sentAt, result });
}
