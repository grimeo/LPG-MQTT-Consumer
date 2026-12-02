# Smart LPG — Integration Guide (v1)

Firmware publishes → worker stores → dashboard listens. Full contract: [smart-lpg-data-contract-v1.md](smart-lpg-data-contract-v1.md).

## 1. Firmware (ESP32 mother)

### Connection
| Setting | Value | Why |
|---|---|---|
| Protocol | MQTT 3.1.1 | |
| Client ID | device ID, e.g. `device-001` | must be unique on the broker |
| Keep-alive | 60 s | the broker sends the Last Will about 90 s after the device drops |
| Last Will | topic `.../status`, QoS 1, retained, `{"schemaVersion":1,"status":"offline"}` | marks the device offline on power or Wi-Fi loss |

### Topics
| Topic | QoS | Retain | When |
|---|---|---|---|
| `smartlpg/v1/devices/{deviceId}/status` | 1 | yes | right after every connect |
| `smartlpg/v1/devices/{deviceId}/telemetry` | 1 | no | every 300 s, **and immediately when `mq6.status` changes** (a leak can't wait) |

### Status
```json
{"schemaVersion":1,"status":"online"}
```

### Telemetry
```json
{
  "schemaVersion": 1,
  "bootId": "a3f9c2e17b04",
  "sequence": 42,
  "sentAt": "2026-11-27T09:40:00.000Z",
  "power": { "motherBatteryPercent": 92, "childBatteryPercent": 87 },
  "sensors": {
    "loadCell": { "grossWeightKg": 22.0, "rawCounts": 220000, "stable": true },
    "mq6": { "rawAdc": 300, "status": "normal" }
  }
}
```

| Field | Rule | Why |
|---|---|---|
| `schemaVersion` | `1` | |
| `bootId` | new random ID each boot; `A–Z a–z 0–9 -`, 1–64 chars | with `sequence`, identifies the message |
| `sequence` | int, 0 at boot, +1 per message | duplicate check and message order |
| `sentAt` | UTC `YYYY-MM-DDTHH:mm:ss[.sss]Z`; sync NTP first | before 2024 or more than 5 min ahead is rejected |
| `motherBatteryPercent`, `childBatteryPercent` | 0–100 | |
| `grossWeightKg` | ≥ 0, cylinder plus LPG | the worker subtracts the tare |
| `rawCounts` | int, raw HX711 | diagnostics |
| `stable` | `true` only when the weight is settled | unstable readings skip the LPG alarms |
| `rawAdc` | int 0–4095 | raw MQ-6 value, not PPM |
| `mq6.status` | `normal` \| `warning` \| `alarm` \| `fault` \| `unknown` | `alarm` raises `gas_leak` |

A missing or invalid field rejects the whole message; extra fields are ignored. A retry must reuse the same `bootId` and `sequence`.

### Alarms (decided by the worker; example cylinder: 11 kg capacity, 14 kg tare)
| Device sends | Result |
|---|---|
| `grossWeightKg: 15.8` (≤ 20%) | `low_lpg` |
| `grossWeightKg: 14.8` (≤ 10%) | `critical_lpg` |
| `mq6.status: "alarm"` | `gas_leak` |
| Last Will | `device_offline` |
| `"status":"online"` after offline | `device_online` |

Each alarm fires once per change and clears silently when the reading recovers.

Test without hardware: `.\scripts\trigger.ps1 <scenario>` (see [README.md](README.md)).

## 2. Dashboard (Firestore `onSnapshot`)

| UI | Listen to | Fields |
|---|---|---|
| My device | `devices` where `ownerUid == uid` | doc ID |
| LPG level, weight, gas, batteries, health | `devices/{deviceId}` | `latest.sensors`, `latest.power`, `latest.receivedAt`, `capacityKg`, `tareWeightKg`, `status`, `lastSeenAt`, `name` |
| Alarm history | `devices/{deviceId}/events` ordered by `occurredAt` desc, `limit(20)` | `type`, `severity`, `message`, `occurredAt` |
| Notifications | `users/{uid}/notifications` ordered by `createdAt` desc, `limit(50)` | `type`, `title`, `message`, `createdAt`, `read` |

- Net kg and %: `calculateNetWeight(gross, tareWeightKg)` and `calculateRemainingPercent(net, capacityKg)`.
- Connection: `getDeviceConnection(lastSeenAt.toDate())`. `status: "offline"` means offline straight away.
- The only write allowed: `{ read: true }` on a notification.
- Don't read `alarmState` (worker-only) or `readings` (raw history).

## 3. TODO

- [ ] **Worker: add `dailyUsage/{YYYY-MM-DD}`** per device. The usage chart and days-remaining need it, and computing it from readings costs about 8,600 reads per 30 days. Until then, use `DEFAULT_DAILY_USAGE_KG`.
- [ ] **Dashboard: replace polling with `onSnapshot`** for the listeners above.
- [ ] **Dashboard: remove firmware version, uptime and IP** from device health; the payload no longer has them.
- [ ] **Dashboard: drop the alarm "acknowledged" column**, or show the matching notification's `read` (same ID).
- [ ] **Dashboard: add `gas_leak`** to `notificationMeta.js`.
- [ ] **Later alarms:** gas warning, gas sensor fault, low battery, cylinder replaced. Their data is already stored.
