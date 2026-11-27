
import { db } from "../src/config/firebase";

async function seedFirestore() {
  const deviceRef = db.collection("devices").doc("device-001");
  const cylinderRef = deviceRef
    .collection("cylinders")
    .doc("cylinder-001");

  await db.runTransaction(async (transaction) => {
    transaction.set(deviceRef, {
      ownerUid: "test-user-001",
      name: "Kitchen LPG Monitor",
      status: "offline",
      currentCylinderId: "cylinder-001",
      firmwareVersion: "0.3.1",
      uptimeSeconds: 0,
      publishIntervalSeconds: 300,
      wifiRssiDbm: null,
      motherBatteryPercent: 100,
      childBatteryPercent: 100,
      lastSeenAt: null,
      lastReadingAt: null,
      latestReading: null,
    });

    transaction.set(cylinderRef, {
      label: "11kg LPG Cylinder",
      capacityKg: 11,
      tareWeightKg: 8,
      status: "active",
      installedAt: null,
      removedAt: null,
    });
  });

  console.log("Firestore seed completed.");
  console.log("Device: device-001");
  console.log("Cylinder: cylinder-001");
}

seedFirestore().catch((error) => {
  console.error("Firestore seed failed:", error);
  process.exitCode = 1;
});
