# lpg-worker

MQTT → Firestore worker for Smart LPG. It stores every reading the mother publishes, keeps each device's `latest` fresh and writes events. Contract: [mqtt-firestore-contract.md](mqtt-firestore-contract.md).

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
NODE_ENV=production                    # on EC2: logs as JSON lines; leave empty locally for readable lines
LOG_LEVEL=info                         # optional
```

## Run locally

```powershell
mosquitto -c mosquitto-local.conf -v                                       # 1. broker (or the Mosquitto service)
bun run seed trigger-device-001 <firebase-auth-uid> "Trigger Device 001"   # 2. device doc
bun run dev                                                                # 3. worker
```

## Simulate the mother

`.\scripts\trigger.ps1 <scenario> [-DeviceId trigger-device-001] [-BrokerHost 127.0.0.1] [-Port 1883]`

| Scenario | Sends | Worker logs |
|---|---|---|
| `reset` | nothing; state back to 0.5 kg, level normal, gas normal, flat | |
| `online` / `offline` | retained `connection` | `changed` (`device_online` / `device_offline`) |
| `normal` | weight −0.005 kg, level unchanged | `saved` |
| `low` / `critical` / `refill` | 0.045 / 0.02 / 0.5 kg, level `low` / `critical` / `normal` | `saved events=lpg_low` / `lpg_critical` / `lpg_refilled` |
| `gas-leak` / `gas-clear` | gas `alarm` / `normal` | `saved events=gas_leak` / `saved` |
| `tilt` / `flat` | tilt `tilted` 35° / `flat` 1.5° | `saved events=scale_tilted` / `scale_flat` |
| `no-weight` | one reading with only `weight.level` (scale error) | `saved` |
| `late` | one reading dated 60 s ago | `saved-late` |
| `duplicate` | the last reading again | `duplicate` |
| `invalid` | `{"sentAt":"not-a-time"}` | `rejected:sentAt` |

## Scripts

| Command | Does |
|---|---|
| `bun run dev` / `bun start` | run the worker |
| `bun run seed <deviceId> <ownerUid> [name]` | create a device doc or add an owner and set its name (worker fields, readings and events are kept) |
| `bun test` | parser and event tests |
| `bun run typecheck` | type check |
