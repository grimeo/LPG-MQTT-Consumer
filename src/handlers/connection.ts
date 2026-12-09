import { FieldValue } from "firebase-admin/firestore";
import { db } from "../config/firebase";
import { logger } from "../logger";
import { parseConnection } from "../contract/payload";
import { connectionEvent } from "../domain/alarms";

export async function handleConnection(deviceId: string, payload: unknown) {
  const parsed = parseConnection(payload);
  if (!parsed.ok) {
    logger.warn("connection rejected", { deviceId, reason: parsed.reason });
    return;
  }

  const connection = parsed.data;
  const deviceRef = db.collection("devices").doc(deviceId);

  const result = await db.runTransaction(async (transaction) => {
    const device = await transaction.get(deviceRef);
    if (!device.exists) return "unknown-device";

    // Retained messages replay on every worker restart, so only a change is written.
    const type = connectionEvent(device.get("connection"), connection);
    if (!type) return "unchanged";

    const now = FieldValue.serverTimestamp();
    transaction.update(deviceRef, { connection, updatedAt: now });
    transaction.create(deviceRef.collection("events").doc(), { type, occurredAt: now, read: false });
    return "changed";
  });

  const hint = result === "unknown-device" ? { hint: `not in Firestore: bun run seed ${deviceId} <ownerUid>` } : {};
  logger.log(result === "unknown-device" ? "warn" : "info", "connection", { deviceId, connection, result, ...hint });
}
