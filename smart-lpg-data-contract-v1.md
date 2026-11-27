# Smart LPG Data Contract — v1

**Purpose:** Shared contract for the frontend and MQTT worker repositories. Keep field names, types, topic names, and enum values consistent. Changes should be agreed by both sides and reflected in `schemaVersion` when the MQTT payload changes incompatibly.

## 1. System responsibilities

- **Frontend:** Firebase Authentication (email/password), dashboard UI, and Firestore realtime listeners using the Firebase Client SDK.
- **MQTT worker:** Connects to HiveMQ, validates device messages, calculates LPG values, and writes readings, device snapshots, usage, events, and notifications using Firebase Admin SDK.
- **Firestore:** Shared source of truth.
- **No Express API is required for the initial version.** Add a trusted API later for operations such as secure device provisioning if needed.

## 2. Firestore structure

```text
users/{uid}
  email: string
  displayName: string
  createdAt: Timestamp
  updatedAt: Timestamp

  notifications/{notificationId}
    eventId: string | null
    deviceId: string
    type: string
    title: string
    message: string
    createdAt: Timestamp
    read: boolean
    readAt: Timestamp | null

devices/{deviceId}
  ownerUid: string
  name: string
  status: "online" | "offline"
  currentCylinderId: string
  firmwareVersion: string
  uptimeSeconds: number
  publishIntervalSeconds: number
  wifiRssiDbm: number | null
  motherBatteryPercent: number
  childBatteryPercent: number
  lastSeenAt: Timestamp
  lastReadingAt: Timestamp
  latestReading: map
  createdAt: Timestamp
  updatedAt: Timestamp

  cylinders/{cylinderId}
    label: string
    capacityKg: number
    tareWeightKg: number
    status: "active" | "removed"
    installedAt: Timestamp
    removedAt: Timestamp | null
    createdAt: Timestamp

  readings/{messageId}
    messageId: string
    cylinderId: string
    bootId: string
    sequence: number
    sentAt: Timestamp
    receivedAt: Timestamp
    grossWeightKg: number
    netLpgKg: number
    remainingPercent: number
    sensors: map
    power: map

  dailyUsage/{YYYY-MM-DD}
    date: string
    usedKg: number
    startGrossWeightKg: number | null
    endGrossWeightKg: number | null
    readingCount: number
    computedAt: Timestamp

  events/{eventId}
    type: string
    severity: "info" | "warning" | "critical"
    message: string
    occurredAt: Timestamp
    status: "open" | "acknowledged" | "resolved"
    acknowledgedAt: Timestamp | null
    acknowledgedBy: string | null
```

### Field notes

- `{uid}` is the Firebase Authentication UID. Never use email as the document ID.
- `{deviceId}` is the stable ESP32 mother-device ID and the MQTT topic identifier.
- `ownerUid` links a device to its user. For the MVP, create/register the device document and its HiveMQ credentials through a trusted/manual provisioning process.
- `currentCylinderId` points to the active cylinder document. The worker uses this document's `capacityKg` and `tareWeightKg` when processing readings.
- `capacityKg` is the LPG capacity, excluding the cylinder tare weight.
- `latestReading` is a dashboard snapshot, not the historical record. The worker updates it whenever it saves a valid reading.
- `readings/{messageId}` uses the MQTT `messageId` as its document ID to make duplicate delivery idempotent.
- Firestore date/time fields are stored as Firestore `Timestamp` values. MQTT timestamps arrive as UTC ISO-8601 strings and are converted by the worker.
- `dailyUsage` is an aggregated collection for charts; do not calculate the full chart from every raw reading on each dashboard load.
- Events record system occurrences. Notifications are user-facing copies of events and have their own `read` state.
- The child MCU sends its sensor data to the mother MCU. Only the mother MCU publishes MQTT messages.

## 3. MQTT topics

Replace `{deviceId}` with the registered device ID.

| Topic | Publisher | Subscriber | Purpose |
|---|---|---|---|
| `smartlpg/v1/devices/{deviceId}/telemetry` | ESP32 | Worker | Periodic sensor readings and battery levels |
| `smartlpg/v1/devices/{deviceId}/status` | ESP32 / broker LWT | Worker | Online/offline state |
| `smartlpg/v1/devices/{deviceId}/events` | ESP32 | Worker | Device-originated events, if needed |
| `smartlpg/v1/devices/{deviceId}/commands` | Worker | ESP32 | Reserved for future commands |
| `smartlpg/v1/devices/{deviceId}/command-acks` | ESP32 | Worker | Reserved for future command acknowledgements |

**Initial MQTT settings:** MQTT 3.1.1, QoS 1 for telemetry and status, no retain for telemetry, retain for status, TLS in cloud environments. Suggested telemetry interval: 300 seconds.

The ESP32 credentials must only publish/subscribe to topics belonging to that device. The worker uses separate broker credentials and subscribes to `smartlpg/v1/devices/+/telemetry`, `.../status`, and `.../events`.

## 4. Telemetry payload — v1

Publish to `smartlpg/v1/devices/{deviceId}/telemetry`.

```json
{
  "schemaVersion": 1,
  "messageId": "msg-uuid-0001",
  "bootId": "boot-uuid-0001",
  "sequence": 42,
  "sentAt": "2026-11-26T09:18:00.000Z",
  "device": {
    "firmwareVersion": "0.3.1",
    "uptimeSeconds": 273120,
    "publishIntervalSeconds": 300,
    "wifiRssiDbm": -62
  },
  "power": {
    "motherBatteryPercent": 92,
    "childBatteryPercent": 87
  },
  "sensors": {
    "loadCell": {
      "grossWeightKg": 20.2,
      "rawCounts": 123456,
      "stable": true
    },
    "mq6": {
      "rawAdc": 1240,
      "status": "normal"
    }
  }
}
```

### Payload rules

- `messageId`: unique for every telemetry message; UUID recommended.
- `bootId`: new UUID each time the mother ESP32 boots.
- `sequence`: increments for each telemetry message during one boot; reset after reboot when `bootId` changes.
- `sentAt`: UTC ISO-8601 measurement time.
- `grossWeightKg`: measured total weight (LPG plus cylinder).
- `rawCounts`: unconverted load-cell/HX711 reading; useful for diagnostics.
- `stable`: whether the weight measurement passed the device's stability check.
- Battery percentages must be numbers from 0 through 100.
- `mq6.rawAdc` is the raw ADC reading. Do not label it PPM unless a calibrated conversion is implemented and validated.
- `mq6.status` allowed values: `normal`, `warning`, `alarm`, `fault`, `unknown`. The agreed device-side status is informational; worker-side thresholds/calibration remain authoritative for system events.
- Do not include `cylinderId` in telemetry for v1. The worker associates each reading with the registered device's `currentCylinderId` in Firestore.
- **S1-520D fields are intentionally pending** until its measured value, unit, and meaning are confirmed. Add it under `sensors` in a jointly agreed schema revision; do not guess its units.

## 5. Device status and Last Will

On successful MQTT connection, the ESP32 publishes a retained QoS 1 message to the status topic:

```json
{
  "schemaVersion": 1,
  "status": "online",
  "firmwareVersion": "0.3.1"
}
```

Configure the MQTT Last Will on the same topic, retained and QoS 1:

```json
{
  "schemaVersion": 1,
  "status": "offline",
  "reason": "unexpected_disconnect"
}
```

The worker sets `devices/{deviceId}.status` based on this topic and also uses `lastSeenAt` with a timeout as a fallback. The broker LWT does not provide the actual disconnect time; use the worker's receive time for the status update.

## 6. Worker processing contract

For each telemetry message, the worker must:

1. Parse the topic and payload; ensure the topic `deviceId` matches a registered `devices/{deviceId}` document.
2. Validate `schemaVersion`, required fields, numeric ranges, and timestamp format.
3. Ignore or safely reject malformed messages and unknown devices; log the reason without logging secrets.
4. Deduplicate using `readings/{messageId}`. QoS 1 can redeliver messages.
5. Read the device's `currentCylinderId` and active cylinder configuration.
6. Calculate `netLpgKg = max(0, grossWeightKg - tareWeightKg)` and `remainingPercent = clamp(netLpgKg / capacityKg * 100, 0, 100)`.
7. Save the historical reading with both `sentAt` and server-side `receivedAt`.
8. Update the device's `latestReading`, battery fields, firmware, `lastSeenAt`, and `lastReadingAt`.
9. Update daily usage only from valid, stable measurements. Handle weight increases as possible refill/replacement/recalibration; never record negative usage as consumption.
10. Create events/notifications when agreed thresholds or status transitions occur. Avoid generating duplicate alerts for every message while a condition remains active.

Use a Firestore transaction or equivalent idempotent write strategy so duplicate message delivery cannot create duplicate readings or duplicate event side effects.

## 7. Frontend realtime contract

The frontend uses Firebase Client SDK and `onSnapshot()`.

| UI data | Listener/query |
|---|---|
| Current weight, LPG remaining, battery, device status | `devices/{deviceId}` |
| Recent reading history | `devices/{deviceId}/readings`, order by `sentAt` descending, limit to the UI's visible range (for example 50) |
| Usage chart | `devices/{deviceId}/dailyUsage`, ordered by `date` |
| Alarm history | `devices/{deviceId}/events`, order by `occurredAt` descending |
| User notifications | `users/{uid}/notifications`, order by `createdAt` descending |

The frontend queries `devices` with `where("ownerUid", "==", currentUser.uid)`. Firestore Security Rules must restrict reads to the authenticated owner. The client must not write telemetry, device status, cylinders, usage aggregates, or events. It may update only the permitted notification read fields (`read`, `readAt`).

## 8. Security and ownership

- Frontend authentication: Firebase Authentication email/password.
- Frontend data access: Firebase Client SDK, authenticated with Firebase Auth.
- Worker database access: Firebase Admin SDK using a service account locally and a secure deployment secret/identity in production.
- Admin SDK bypasses Firestore Security Rules; the worker must validate that every incoming MQTT `deviceId` exists before writing.
- Never put the service-account JSON, private key, or HiveMQ device credentials in the frontend repository.
- HiveMQ authenticates each ESP32 with unique credentials and per-device topic ACLs. The worker has its own broker credentials.

## 9. Shared change policy

- Field names use `camelCase`.
- Weights use kilograms (`Kg` suffix); percentages are numeric values from 0 to 100.
- MQTT timestamps use UTC ISO-8601. Firestore stores timestamps as `Timestamp`.
- Do not rename/remove a field or change its type without coordinating both repositories.
- Add optional fields compatibly where possible. Increment `schemaVersion` for incompatible MQTT payload changes.
- This document is the v1 reference contract. Keep a copy or link in both repositories.
