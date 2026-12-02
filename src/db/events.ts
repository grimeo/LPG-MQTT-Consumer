import type { DocumentReference, Timestamp, Transaction } from "firebase-admin/firestore";
import { db } from "../config/firebase";
import type { AlarmEvent } from "../domain/alarms";

/**
 * Writes the alarm history entry and the owner's notification in the same
 * transaction. Both share one ID so the UI can link them.
 */
export function writeEvent(
  transaction: Transaction,
  params: {
    deviceRef: DocumentReference;
    ownerUid: string;
    event: AlarmEvent;
    occurredAt: Timestamp;
    createdAt: Timestamp;
  },
) {
  const { deviceRef, ownerUid, event, occurredAt, createdAt } = params;
  const eventRef = deviceRef.collection("events").doc();

  transaction.create(eventRef, {
    type: event.type,
    severity: event.severity,
    message: event.message,
    occurredAt,
  });

  transaction.create(
    db.collection("users").doc(ownerUid).collection("notifications").doc(eventRef.id),
    {
      deviceId: deviceRef.id,
      type: event.type,
      title: event.title,
      message: event.message,
      createdAt,
      read: false,
    },
  );
}
