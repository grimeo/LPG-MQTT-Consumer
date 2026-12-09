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
  logger.info("connection processing", { deviceId, connection });
  const deviceRef = db.collection("devices").doc(deviceId);

  const { registered, event } = await db.runTransaction(async (transaction) => {
    const device = await transaction.get(deviceRef);

    // Retained messages replay on every worker restart, so only a change is written.
    const type = connectionEvent(device.get("connection"), connection);
    if (!type) return { registered: false, event: null };

    const now = FieldValue.serverTimestamp();
    if (device.exists) transaction.update(deviceRef, { connection, updatedAt: now });
    else transaction.create(deviceRef, { connection, updatedAt: now });
    transaction.create(deviceRef.collection("events").doc(), { type, occurredAt: now, read: false });
    return { registered: !device.exists, event: type };
  });

  if (registered) {
    logger.info("device registered", { deviceId, hint: `no owner yet: claim it in the dashboard, or bun run seed ${deviceId} <ownerUid>` });
  }
  if (event) logger.info("connection saved", { deviceId, connection, wrote: ["connection"], events: [event] });
  else logger.info("connection skipped", { deviceId, connection, result: "unchanged" });
}
