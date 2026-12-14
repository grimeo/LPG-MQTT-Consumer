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
].join("; ");

const VERIFY_SECONDS = 30;
const subscribed = `sudo journalctl _SYSTEMD_INVOCATION_ID=$run -o cat | grep -q "MQTT subscribed"`;
const VERIFY = [
  "run=$(systemctl show -p InvocationID --value lpg-worker)",
  `for i in $(seq ${VERIFY_SECONDS}); do systemctl is-active --quiet lpg-worker || break; ${subscribed} && break; sleep 1; done`,
  "sudo journalctl _SYSTEMD_INVOCATION_ID=$run -o cat -n 15 --no-pager",
  `systemctl is-active --quiet lpg-worker && ${subscribed}`,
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

const verify = Bun.spawn(["ssh", ...sshOptions, target, VERIFY], { stdout: "inherit", stderr: "inherit" });
if ((await verify.exited) !== 0) {
  fail(`\nDeploy FAILED: lpg-worker isn't running or didn't subscribe to MQTT within ${VERIFY_SECONDS} s (logs above)`);
}
console.log("\nDeploy OK: lpg-worker is running and subscribed to MQTT");
console.log(`Live logs: ssh -i "${keyPath}" ${target} journalctl -u lpg-worker -f`);
