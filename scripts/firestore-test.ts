import { db } from "../src/config/firebase";
import { FieldValue } from "firebase-admin/firestore";

const testRef = db
  .collection("_dev")
  .doc("firestore-connection-test");

try {
  console.log("Connecting to Firestore...");

  // Create a test document
  await testRef.set({
    message: "Bun connected to Firestore!",
    runtime: "Bun",
    createdAt: FieldValue.serverTimestamp(),
  });

  // Retrieve the document
  const snapshot = await testRef.get();

  if (!snapshot.exists) {
    throw new Error("Test document was not found.");
  }

  console.log("Successfully connected to Firestore!");
  console.log("Document data:", snapshot.data());

} catch (error) {
  console.error("Firestore connection failed:", error);
  process.exitCode = 1;
}