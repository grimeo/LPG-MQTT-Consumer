# lpg-worker

MQTT → Firestore worker for Smart LPG. It stores raw ESP32 readings, keeps each device's `latest` values fresh and raises alarms with notifications. Contract: [smart-lpg-data-contract-v1.md](smart-lpg-data-contract-v1.md).

## Setup

```bash
bun install
```

`.env` (Bun loads it automatically):

```env
MQTT_BROKER_URL=mqtt://127.0.0.1:1883
MQTT_CLIENT_ID=lpg-worker-local        # fixed: keeps the broker session between restarts
MQTT_USERNAME=
MQTT_PASSWORD=
FIREBASE_SERVICE_ACCOUNT_PATH=credentials/<service-account>.json
# or FIREBASE_SERVICE_ACCOUNT_BASE64=<base64 of the JSON>   (takes priority)
```

## Run locally

```powershell
mosquitto -c mosquitto-local.conf -v      # 1. broker
bun run seed <your-firebase-auth-uid>     # 2. create/reset devices/device-001
bun run dev                               # 3. worker (restarts on file changes)
```

## Simulate the ESP32

```powershell
.\scripts\trigger.ps1 <scenario> [-DeviceId device-001] [-BrokerHost 127.0.0.1] [-Port 1883]
```

| Scenario | Sends | Worker result |
|---|---|---|
| `reset` | nothing; new bootId, 22.0 kg, gas normal | n/a |
| `online` / `offline` | retained status | `device_online` / `device_offline` on change |
| `normal` | weight −0.1 kg | saved |
| `low` | 15.8 kg (16.4%) | `low_lpg` |
| `critical` | 14.8 kg (7.3%) | `critical_lpg` |
| `refill` | 25.0 kg (100%) | LPG alarm clears |
| `gas-leak` / `gas-clear` | mq6 `alarm` / `normal` | `gas_leak` / clears |
| `unstable` | `stable:false`, 3.0 kg (one message) | saved, LPG not evaluated |
| `duplicate` | last telemetry again | `duplicate` |
| `invalid` | malformed payload | `rejected:sequence` |

Example run: `reset`, `online`, `normal`, `low`, `low`, `critical`, `refill`, `gas-leak`, `gas-clear`, `offline`. Each alarm fires once.

## Scripts

| Command | Does |
|---|---|
| `bun run dev` / `bun start` | run the worker |
| `bun run seed <uid>` | create/reset `devices/device-001` (11 kg capacity, 14 kg tare) |
| `bun test` | alarm logic tests |
| `bun run typecheck` | type check |

## Security rules

`firestore.rules` lets owners read their devices, readings, events and notifications, and mark notifications read. Deploy with `firebase deploy --only firestore:rules`, or paste the file into the Firebase console.
