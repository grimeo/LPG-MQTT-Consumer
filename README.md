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

| Key | Where to get it |
|---|---|
| `MQTT_BROKER_URL` | HiveMQ Cloud → your cluster → Overview → host; `mqtts://<host>:8883` |
| `MQTT_USERNAME`, `MQTT_PASSWORD` | HiveMQ Cloud → Access Management → Credentials (the worker's) |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Firebase console → Project settings → Service accounts → Generate new private key; save it in `credentials/` |
| `EC2_HOST` | AWS console (Sydney) → EC2 → Instances → Public IPv4 address; changes after a stop/start |
| `EC2_KEY_PATH` | the instance's `.pem` (from the owner) |

## Run locally

`.env` points at HiveMQ; local Mosquitto is only for `trigger.ps1`:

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

## Deploy (EC2)

Needs the `.env` and the `.pem` from the owner, shared privately.

```powershell
bun run deploy
```

The deploy waits up to 30 s for the restarted worker, prints its logs, then ends with `Deploy OK` (running and subscribed to MQTT) and the live-logs command, or `Deploy FAILED` (exit code 1). SSH refused: run `icacls <pem> /inheritance:r /grant:r "$env:USERNAME:(R)"` once, or check the EC2 security group allows SSH.

## Logs on EC2

From a terminal:

```powershell
$KEY = "C:\Users\<you>\Downloads\lpg-worker.pem"
$EC2 = "ubuntu@<EC2_HOST>"
ssh -i $KEY $EC2 journalctl -u lpg-worker -f                           # live (Ctrl+C stops watching, not the worker)
ssh -i $KEY $EC2 journalctl -u lpg-worker -n 100 --no-pager            # last 100 lines
ssh -i $KEY $EC2 "journalctl -u lpg-worker --since '10 min ago' --no-pager"
ssh -i $KEY $EC2 "journalctl -u lpg-worker -f | grep <deviceId>"       # one device
ssh -i $KEY $EC2 systemctl status lpg-worker                           # running?
ssh -i $KEY $EC2 sudo systemctl restart lpg-worker
```

From the AWS console (no `.pem`, needs a login to the AWS account):

1. console.aws.amazon.com → region **Asia Pacific (Sydney)**
2. EC2 → **Instances** → select the instance → **Connect**
3. **EC2 Instance Connect** tab → user `ubuntu` → **Connect**
4. Run the commands above without `ssh -i …`, e.g. `journalctl -u lpg-worker -f`

| Line | Means |
|---|---|
| `received` → `processing` → `saved` | stored (`wrote`, `events`) |
| `device registered` | new device, no owner yet: claim it in the dashboard or seed it |
| `skipped` / `rejected` | duplicate / bad payload (`reason`) |
| `MQTT broker unreachable` | network or broker down; it keeps retrying |

## Lost the `.pem`

AWS can't download it again. Make a new one and let the instance accept it:

1. EC2 → **Key pairs** → **Create key pair** (RSA, `.pem`)
2. On your PC: `ssh-keygen -y -f <new>.pem` prints its public key
3. In the browser terminal (EC2 Instance Connect): `echo "<public key>" >> ~/.ssh/authorized_keys`

Then set `EC2_KEY_PATH` to the new file.

## Scripts

| Command | Does |
|---|---|
| `bun run dev` / `bun start` | run the worker |
| `bun run seed <deviceId> <ownerUid> [name]` | create a device doc or add an owner and set its name (worker fields, readings and events are kept; devices also register themselves on their first reading) |
| `bun run deploy` | deploy to EC2 with the `.env` values |
| `bun test` | parser and event tests |
| `bun run typecheck` | type check |
