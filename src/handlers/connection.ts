import { FieldValue } from "firebase-admin/firestore";
import { db } from "../config/firebase";
import { parseConnection } from "../contract/payload";
import { connectionEvent } from "../domain/alarms";

export async function handleConnection(deviceId: string, payload: unknown) {
  const parsed = parseConnection(payload);
  if (!parsed.ok) {
    console.warn(`[${deviceId}] connection rejected:${parsed.reason}`);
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

  const log = result === "unknown-device" ? console.warn : console.log;
  log(`[${deviceId}] connection ${connection} ${result}`);
}
