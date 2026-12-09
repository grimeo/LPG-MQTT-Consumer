# lpg-worker

MQTT → Firestore worker for Smart LPG. It stores every reading the mother publishes, keeps each device's `latest` fresh and writes events. Contract: [mqtt-firestore-contract.md](mqtt-firestore-contract.md).

## Setup

```bash
bun install
```

One `.env` for local runs and deploys (Bun loads it automatically):

```env
MQTT_BROKER_URL=mqtts://<cluster>.s1.eu.hivemq.cloud:8883   # local Mosquitto: mqtt://127.0.0.1:1883
MQTT_CLIENT_ID=lpg-worker              # fixed: keeps the broker session between restarts; the deploy adds -ec2
MQTT_USERNAME=                         # the worker's own HiveMQ credentials
MQTT_PASSWORD=
FIREBASE_SERVICE_ACCOUNT_PATH=credentials/<service-account>.json
# or FIREBASE_SERVICE_ACCOUNT_BASE64=<base64 of the JSON>   (takes priority)
NODE_ENV=                              # empty locally for readable lines; the deploy sets production (JSON lines)
LOG_LEVEL=info                         # optional
EC2_HOST=                              # deploy only: the instance's public IP
EC2_KEY_PATH=                          # deploy only: the .pem key
```

## Run locally

```powershell
mosquitto -c mosquitto-local.conf -v                                       # 1. broker (or the Mosquitto service)
bun run seed trigger-device-001 <firebase-auth-uid> "Trigger Device 001"   # 2. device doc
bun run dev                                                                # 3. worker
```

## Simulate the mother

`.\scripts\trigger.ps1 <scenario> [-DeviceId trigger-device-001] [-BrokerHost 127.0.0.1] [-Port 1883]`

Each message logs `<kind> received`, `<kind> processing`, then the last line below.

| Scenario | Sends | Worker logs |
|---|---|---|
| `reset` | nothing; state back to 0.5 kg, level normal, gas normal, flat | |
| `online` / `offline` | retained `connection` | `connection saved`, events `device_online` / `device_offline` |
| `normal` | weight −0.005 kg, level unchanged | `telemetry saved` |
| `low` / `critical` / `refill` | 0.045 / 0.02 / 0.5 kg, level `low` / `critical` / `normal` | `telemetry saved`, events `lpg_low` / `lpg_critical` / `lpg_refilled` |
| `gas-leak` / `gas-clear` | gas `alarm` / `normal` | `telemetry saved`, events `gas_leak` / none |
| `tilt` / `flat` | tilt `tilted` 35° / `flat` 1.5° | `telemetry saved`, events `scale_tilted` / `scale_flat` |
| `no-weight` | one reading with only `weight.level` (scale error) | `telemetry saved` |
| `late` | one reading dated 60 s ago | `telemetry saved`, wrote only `readings/…` |
| `duplicate` | the last reading again | `telemetry skipped` (`duplicate`) |
| `invalid` | `{"sentAt":"not-a-time"}` | `telemetry rejected` (`sentAt`) |

## Scripts

| Command | Does |
|---|---|
| `bun run dev` / `bun start` | run the worker |
| `bun run seed <deviceId> <ownerUid> [name]` | create a device doc or add an owner and set its name (worker fields, readings and events are kept; devices also register themselves on their first reading) |
| `bun run deploy` | deploy to EC2 with the `.env` values |
| `ssh -i <EC2_KEY_PATH> ubuntu@<EC2_HOST> journalctl -u lpg-worker -f` | live logs on EC2 |
| `bun test` | parser and event tests |
| `bun run typecheck` | type check |

SSH refused: run `icacls <pem> /inheritance:r /grant:r "$env:USERNAME:(R)"` once, or allow your current IP for SSH in the EC2 security group.
