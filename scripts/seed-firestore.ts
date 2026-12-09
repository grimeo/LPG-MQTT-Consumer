import { FieldValue } from "firebase-admin/firestore";
import { db } from "../src/config/firebase";

const [deviceId, ownerUid, name = "Kitchen LPG Monitor"] = process.argv.slice(2).filter((arg) => arg !== "--");

if (!deviceId || !ownerUid) {
  console.error("Usage: bun run seed <deviceId> <ownerUid> [name]");
  process.exit(1);
}

await db
  .collection("devices")
  .doc(deviceId)
  .set({ ownerUids: FieldValue.arrayUnion(ownerUid), ownerUid: FieldValue.delete(), name }, { merge: true });

console.log(`Seeded devices/${deviceId} (owner ${ownerUid} added, "${name}"). Worker fields, readings and events are kept.`);
