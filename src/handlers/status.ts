
import { db } from "../config/firebase";
import { Timestamp } from "firebase-admin/firestore";

export async function handleStatus(
  deviceId: string,
  payload: string
) {
  try {
    const data = JSON.parse(payload);

    if (
      data?.schemaVersion !== 1 ||
      !["online", "offline"].includes(data.status)
    ) {
      console.error(`[${deviceId}] Invalid status payload.`);
      return;
    }

    const deviceRef = db.collection("devices").doc(deviceId);

    const snapshot = await deviceRef.get();

    if (!snapshot.exists) {
      console.error(`[${deviceId}] Unknown device.`);
      return;
    }

    const now = Timestamp.now();

    const update: Record<string, unknown> = {
      status: data.status,
      updatedAt: now,
    };

    if (data.status === "online") {
      update.lastSeenAt = now;
    }

    if (typeof data.firmwareVersion === "string") {
      update.firmwareVersion = data.firmwareVersion;
    }

    await deviceRef.update(update);

    console.log(`[${deviceId}] Status: ${data.status}`);
  } catch (error) {
    console.error(`[${deviceId}] Status processing failed:`, error);
  }
}
