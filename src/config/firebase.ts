import {
  cert,
  getApp,
  getApps,
  initializeApp,
} from "firebase-admin/app";

import { getFirestore } from "firebase-admin/firestore";
import { resolve } from "node:path";

function getCredential() {
  const base64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  const path = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

  if (base64) {
    const serviceAccount = JSON.parse(
      Buffer.from(base64, "base64").toString("utf8")
    );

    return cert(serviceAccount);
  }

  if (path) {
    return cert(resolve(process.cwd(), path));
  }

  throw new Error("Firebase credentials are not configured.");
}

const app = getApps().length
  ? getApp()
  : initializeApp({
      credential: getCredential(),
    });

export const db = getFirestore(app);