# Smart LPG Data Contract — v1 (MVP)

Shared reference for the ESP32 firmware, the MQTT worker and the frontend. Field names, types, topics and enum values must match exactly. `scripts/trigger.ps1` publishes the reference payloads.

## 1. Responsibilities

| Part | Does |
|---|---|
| ESP32 (mother MCU) | Publishes telemetry and status. The child MCU sends its data to the mother. Only the mother publishes. |
| MQTT worker | Validates messages, stores raw readings, keeps `latest` fresh, raises alarms and writes notifications (Firebase Admin SDK). |
| Firestore | Source of truth. |
| Frontend | Firebase Auth, plus realtime reads (`onSnapshot`). Writes only `notifications.read`. |

## 2. MQTT topics

| Topic | Publisher | QoS | Retained |
|---|---|---|---|
| `smartlpg/v1/devices/{deviceId}/telemetry` | ESP32 | 1 | no |
| `smartlpg/v1/devices/{deviceId}/status` | ESP32 + its Last Will | 1 | yes |
| `.../events`, `.../commands`, `.../command-acks` | reserved, not used in v1 | | |

MQTT 3.1.1. Each ESP32 may only publish to `smartlpg/v1/devices/{its-id}/#`. The worker has its own credentials.

## 3. Telemetry payload

```json
{
  "schemaVersion": 1,
  "bootId": "boot-uuid-0001",
  "sequence": 42,
  "sentAt": "2026-11-27T09:40:00.000Z",
  "power": { "motherBatteryPercent": 92, "childBatteryPercent": 87 },
  "sensors": {
    "loadCell": { "grossWeightKg": 20.2, "rawCounts": 123456, "stable": true },
    "mq6": { "rawAdc": 1240, "status": "normal" }
  }
}
```

| Field | Rule |
|---|---|
| `schemaVersion` | `1` |
| `bootId` | New random ID on every boot; `A–Z a–z 0–9 -`, 1–64 chars |
| `sequence` | Integer ≥ 0; +1 per message; restarts when `bootId` changes |
| `sentAt` | UTC ISO-8601 ending in `Z` (ms optional). Must be NTP-synced: before 2024 or more than 5 min ahead is rejected |
| `motherBatteryPercent`, `childBatteryPercent` | 0–100 |
| `grossWeightKg` | ≥ 0. Total weight: LPG plus cylinder |
| `rawCounts` | Integer, raw HX711 value (diagnostics) |
| `stable` | `true` when the weight passed the device's stability check |
| `rawAdc` | Integer 0–4095 (ESP32 12-bit ADC). Not PPM |
| `mq6.status` | `normal` \| `warning` \| `alarm` \| `fault` \| `unknown` |

Firmware rules:
- Publish every 300 s.
- Publish **immediately** when `mq6.status` changes.
- Unknown extra fields are ignored and not stored.

## 4. Status payload

- On connect, publish retained: `{"schemaVersion":1,"status":"online"}`.
- Last Will, same topic, retained, QoS 1: `{"schemaVersion":1,"status":"offline"}`.

## 5. Firestore structure

```text
devices/{deviceId}
  ownerUid: string              Firebase Auth UID of the owner
  name: string
  capacityKg: number            LPG capacity, excluding the cylinder
  tareWeightKg: number          empty cylinder weight
  status: "online" | "offline"
  lastSeenAt: Timestamp | null  last telemetry or online status received
  latest: { bootId, sequence, sentAt, receivedAt, power, sensors } | null
  alarmState: { lpg: "normal" | "low" | "critical", gasLeak: boolean }   worker-only
  createdAt, updatedAt: Timestamp

  readings/{bootId}_{sequence}  raw data history, one doc per message
    schemaVersion, bootId, sequence, sentAt, receivedAt, power, sensors

  events/{eventId}              alarm history
    type, severity: "info" | "warning" | "critical", message, occurredAt

users/{uid}/notifications/{eventId}   same ID as the event
  deviceId, type, title, message, createdAt, read: boolean
```

- One device = one cylinder. To use a different cylinder size, change `capacityKg` / `tareWeightKg`.
- Readings are raw. Compute `netLpgKg = max(0, gross − tare)` and `remainingPercent = clamp(net / capacity × 100, 0, 100)` where needed.
- All times are Firestore `Timestamp`s.

## 6. Worker processing

Telemetry runs in one transaction:
1. Validate the payload.
2. Duplicate check on `readings/{bootId}_{sequence}`.
3. Check the device is registered.
4. Store the reading.
5. If the reading is newer, update `latest`, `lastSeenAt` and `alarmState` and write events.

"Newer" means a higher `sequence` in the same boot, or a later `sentAt` across boots. Late messages are stored as history only.

The status update sets `status`, and `lastSeenAt` when online. It writes an event only when the status changes.

## 7. Alarms

| type | Fires when | Clears when | severity |
|---|---|---|---|
| `low_lpg` | level ≤ 20% | level ≥ 25% | warning |
| `critical_lpg` | level ≤ 10% | level ≥ 15% (back to low) | critical |
| `gas_leak` | `mq6.status` becomes `alarm` | status no longer `alarm` | critical |
| `device_offline` | status changes online → offline | n/a | warning |
| `device_online` | status changes offline → online | n/a | info |

- Each alarm fires once per change, and clears silently.
- LPG is evaluated only when `stable` is true and `grossWeightKg ≥ tareWeightKg − 1`; a lifted cylinder is not "empty".

## 8. Frontend reads

| UI | Query |
|---|---|
| Current values, status | `devices/{deviceId}` (`latest`, `status`, `lastSeenAt`) |
| Reading history | `devices/{deviceId}/readings` ordered by `sentAt` desc, limited |
| Alarm history | `devices/{deviceId}/events` ordered by `occurredAt` desc |
| Notifications | `users/{uid}/notifications` ordered by `createdAt` desc |
| My devices | `devices` where `ownerUid == uid` |

Access is enforced by `firestore.rules`.

## 9. Change policy

- Fields use `camelCase`; weights end in `Kg`; percentages are 0–100.
- Adding an optional field is compatible.
- Renaming, removing or changing a field's type requires `schemaVersion: 2`.
