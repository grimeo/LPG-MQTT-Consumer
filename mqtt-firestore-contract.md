# Smart LPG MQTT → Firestore contract

Shared reference for the mother firmware, the worker and the dashboard. Names, types, topics and values must match exactly. `scripts/trigger.ps1` publishes these payloads. 

## 1. Who does what

| Part | Does |
|---|---|
| Mother (ESP32) | Publishes readings and its connection. Decides the LPG level and sounds its alarms (buzzer, LCD) |
| Worker | Validates, stores every reading with its weight values, keeps `latest` fresh, writes events (Firebase Admin SDK) |
| Firestore | The dashboard's source of truth |
| Dashboard | Firebase Auth and `onSnapshot` reads. Also subscribes to `telemetry` over MQTT/WebSocket (read-only). Writes only `events/*.read` |

## 2. MQTT

| Topic | Publisher | QoS | Retained | Payload |
|---|---|---|---|---|
| `smartlpg/v1/devices/{deviceId}/telemetry` | Mother | 1 | no | A reading (below) |
| `smartlpg/v1/devices/{deviceId}/connection` | Mother on connect; broker as the Last Will | 1 | yes | `{"connection":"online"}` / `{"connection":"offline"}` |

- MQTT 3.1.1, keep-alive 60 s. `deviceId`: `lpg-` + the mother's MAC (12 lowercase hex digits), also its MQTT client ID. Simulator: `trigger-device-001`.
- Each mother may only publish under its own `deviceId`. The worker has its own credentials. The dashboard connects over WebSocket (local `ws://…:9001`, HiveMQ `wss://…:8884/mqtt`) with a subscribe-only credential, because its credentials are public.

```json
{"sentAt":"2026-12-08T13:00:00.123Z","weight":{"totalKg":0.312,"level":"normal"},"gas":{"status":"normal"},"tilt":{"angleDeg":2.1,"status":"flat"}}
```

| Field | Rule |
|---|---|
| `sentAt` | UTC `YYYY-MM-DDTHH:mm:ss.sssZ`, ms required. ≥ 2024-01-01, ≤ worker clock + 5 min. Strictly increasing per device: it identifies the reading |
| `weight` | Sent by the mother with every reading; needs at least one of its fields |
| `weight.totalKg` | Number ≥ 0, LPG only (the child is tared with the empty cylinder). Left out on a scale error or a lifted cylinder |
| `weight.level` | `normal` \| `low` \| `critical`: the mother's LPG level (≤ 50 g low, ≤ 25 g critical, each ends 25 g higher; kept while the cylinder is tilted or the scale errors; `normal` while it's lifted). Older firmware leaves it out |
| `gas.status` | Required. `normal` \| `alarm` \| `unknown` (warming up or no sensor) |
| `tilt.angleDeg`, `tilt.status` | Optional group, both fields. 0–180; `flat` \| `tilted`. Left out while the sensor isn't ready |

A present `gas` or `tilt` group must be complete. Unknown fields are dropped. An invalid message is logged and dropped.

## 3. Firestore

```text
users/{uid}
  email, createdAt, deviceId?   lpg-core-api

devices/{deviceId}
  ownerUids, name     config (bun run seed, lpg-core-api claim)
  connection          "online" | "offline"
  latest              { sentAt: Timestamp, weight?, gas, tilt? }   newest reading
  updatedAt           server time of the worker's last write to this doc

devices/{deviceId}/readings/{sentAt}      e.g. 2026-12-08T13:00:00.123Z
  weight?, gas, tilt?
  receivedAt          server time Firestore stored it
  rawData             the MQTT payload as received, before the checks and the added weight values

weight (on latest and readings)
  totalKg?, level?    as published
  lpgG?, grossG?, percent?   only with totalKg: LPG grams, + 220 g tare, LPG ÷ 500 g (1 decimal, max 100)

devices/{deviceId}/events/{auto-id}
  type, occurredAt, read
```

| Decision | Why |
|---|---|
| `latest` on the device doc | Telemetry isn't retained: one snapshot gives the dashboard the current state |
| The level comes from the mother; the worker adds only plain math | The level depends on the weight's history (hysteresis, tilt, lifts, reboots), which only the mother has. The dashboard does no LPG math |
| Events hold only `type`, `occurredAt`, `read` | Text, title and severity are fixed per type, so the dashboard maps them. Values live in `readings/{occurredAt as ISO string}` |
| Reading ID = `sentAt` | Duplicate check and time order in one. Newest first (`orderBy(documentId(), "desc")`) needs a one-time index; ascending doesn't |

## 4. Worker

**Telemetry**, one transaction:
1. Duplicate (`readings/{sentAt}` exists) → log and drop. No device doc → this write creates it (no owner until claimed or seeded).
2. Store the reading.
3. Not newer than `latest.sentAt` → stop: history only.
4. Replace `latest`, set `updatedAt`, write the events below.

**Connection:** writes `connection`, `updatedAt` and an event only when the value changes, because retained messages replay on every worker restart, so a retained `offline` for an unknown ID writes nothing. Telemetry never changes `connection`.

## 5. Events

| `type` | Fires when | Compared with |
|---|---|---|
| `gas_leak` | `gas.status` becomes `alarm` | `latest.gas.status` |
| `scale_tilted` / `scale_flat` | `tilt.status` becomes `tilted` / goes back to `flat` | `latest.tilt.status` |
| `lpg_low` | `weight.level` goes from `normal` to `low` | `latest.weight.level` (missing = `normal`) |
| `lpg_critical` | `weight.level` becomes `critical` | same |
| `lpg_refilled` | `weight.level` goes from `low` or `critical` to `normal` | same |
| `device_online` / `device_offline` | `connection` changes | stored `connection` (missing = offline) |

- `occurredAt` is the reading's `sentAt`; server time for `device_*`. `read` starts `false`.
- Every alarm is an event, even a repeat: an `unknown` gas or a missing tilt in between makes the next alarm a new event. Fetch them all from Firestore.
- No event alerts the owner yet. The dashboard decides which types ring the bell.

## 6. Client access (`firestore.rules`)

| Path | The owner may |
|---|---|
| `devices/{deviceId}`, its `readings` and `events` | read |
| `events/{eventId}` | update `read` only (boolean) |

Everything else is worker-only. Deploy: `firebase deploy --only firestore:rules`, or paste the file into the console.

## 7. Change policy

- Fields are camelCase, event types snake_case, units in the suffix (`Kg`, `Deg`), times end in `At`.
- Adding an optional field is compatible. Renaming, removing or retyping one needs a new topic version (`v2`).
