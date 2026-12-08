import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { resolve } from "node:path";

function credential() {
  const base64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  if (base64) return cert(JSON.parse(Buffer.from(base64, "base64").toString("utf8")));

  const path = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (path) return cert(resolve(process.cwd(), path));

  throw new Error("Firebase credentials are not configured.");
}

export const db = getFirestore(getApps()[0] ?? initializeApp({ credential: credential() }));
