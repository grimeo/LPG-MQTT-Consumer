import { resolve } from "node:path";

const REQUIRED = ["EC2_HOST", "EC2_KEY_PATH", "MQTT_BROKER_URL", "MQTT_CLIENT_ID", "FIREBASE_SERVICE_ACCOUNT_PATH"];

const REMOTE = [
  "set -e",
  "sudo tee /etc/lpg-worker.env >/dev/null",
  "sudo chmod 600 /etc/lpg-worker.env",
  "command -v unzip >/dev/null || (sudo apt-get update -q && sudo apt-get install -y -q unzip)",
  "[ -x ~/.bun/bin/bun ] || curl -fsSL https://bun.sh/install | bash -s bun-v1.4.4",
  "cd ~/lpg-worker",
  "~/.bun/bin/bun install --frozen-lockfile --production",
  "sudo cp deploy/lpg-worker.service /etc/systemd/system/",
  "sudo systemctl daemon-reload",
  "sudo systemctl enable lpg-worker",
  "sudo systemctl restart lpg-worker",
  "sleep 3",
  "sudo journalctl -u lpg-worker -n 15 --no-pager",
].join("; ");

const env = (name: string) => process.env[name]?.trim() ?? "";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function run(command: string[], stdin?: string) {
  const proc = Bun.spawn(command, {
    stdin: stdin === undefined ? "inherit" : Buffer.from(stdin),
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  if (code !== 0) process.exit(code);
}

const missing = REQUIRED.filter((name) => !env(name));
if (missing.length) fail(`Missing in .env: ${missing.join(", ")} (see README)`);
if (!env("MQTT_BROKER_URL").startsWith("mqtts://")) fail("MQTT_BROKER_URL must be the HiveMQ mqtts:// URL to deploy");

const keyPath = resolve(env("EC2_KEY_PATH"));
const credentialsPath = resolve(env("FIREBASE_SERVICE_ACCOUNT_PATH"));
for (const path of [keyPath, credentialsPath]) {
  if (!(await Bun.file(path).exists())) fail(`File not found: ${path}`);
}

const serverEnv = {
  NODE_ENV: "production",
  LOG_LEVEL: env("LOG_LEVEL"),
  MQTT_BROKER_URL: env("MQTT_BROKER_URL"),
  MQTT_CLIENT_ID: `${env("MQTT_CLIENT_ID")}-ec2`,
  MQTT_USERNAME: env("MQTT_USERNAME"),
  MQTT_PASSWORD: env("MQTT_PASSWORD"),
  FIREBASE_SERVICE_ACCOUNT_BASE64: Buffer.from(await Bun.file(credentialsPath).arrayBuffer()).toString("base64"),
};
// Double-quoted for systemd's EnvironmentFile, so any character in a password arrives unchanged.
const envFile = Object.entries(serverEnv)
  .filter(([, value]) => value)
  .map(([name, value]) => `${name}=${JSON.stringify(value)}\n`)
  .join("");

const target = `ubuntu@${env("EC2_HOST")}`;
const sshOptions = ["-i", keyPath, "-o", "StrictHostKeyChecking=accept-new"];

await run(["ssh", ...sshOptions, target, "rm -rf ~/lpg-worker/src ~/lpg-worker/deploy && mkdir -p ~/lpg-worker"]);
await run(["scp", ...sshOptions, "-r", "src", "deploy", "package.json", "bun.lock", "tsconfig.json", `${target}:lpg-worker/`]);
await run(["ssh", ...sshOptions, target, REMOTE], envFile);

console.log(`\nLive logs: ssh -i "${keyPath}" ${target} journalctl -u lpg-worker -f`);
