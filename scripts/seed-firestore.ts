import { Timestamp } from "firebase-admin/firestore";
import { db } from "../src/config/firebase";

// Usage: bun run seed <ownerUid>
// Creates (or resets) devices/device-001. Existing readings and events are kept.

const DEFAULT_OWNER_UID = "test-user-001";
const ownerUid = process.argv.slice(2).find((arg) => arg !== "--") ?? DEFAULT_OWNER_UID;

if (ownerUid === DEFAULT_OWNER_UID) {
  console.warn(`No owner UID given; using "${DEFAULT_OWNER_UID}". Pass your Firebase Auth UID to see notifications in the app.`);
}

const now = Timestamp.now();

try {
  await db.collection("devices").doc("device-001").set({
    ownerUid,
    name: "Kitchen LPG Monitor",
    capacityKg: 11,
    tareWeightKg: 14,
    status: "offline",
    lastSeenAt: null,
    latest: null,
    alarmState: { lpg: "normal", gasLeak: false },
    createdAt: now,
    updatedAt: now,
  });

  console.log(`Seeded devices/device-001 (owner ${ownerUid}, 11 kg capacity, 14 kg tare).`);
} catch (error) {
  console.error("Firestore seed failed:", error);
  process.exitCode = 1;
}
