import mqtt from "mqtt";

const DEVICE_ID = "cu-001";
const reading = {
  sentAt: new Date().toISOString(),
  weight: { level: "normal" },
  gas: { status: "normal" },
  tilt: { angleDeg: 1.5, status: "flat" },
};

const motherSecrets = await Bun.file(new URL("../../../final-project-embedded/mother/secrets.h", import.meta.url)).text();
const secret = (name: string) => motherSecrets.match(new RegExp(`${name}\\[\\] = "([^"]*)"`))?.[1];

const client = mqtt.connect(process.env.MQTT_BROKER_URL!, {
  username: secret("MQTT_USERNAME"),
  password: secret("MQTT_PASSWORD"),
  protocolVersion: 4,
  reconnectPeriod: 0,
});

client.on("connect", () => {
  client.publish(`smartlpg/v1/devices/${DEVICE_ID}/telemetry`, JSON.stringify(reading), { qos: 1 }, (error) => {
    console.log(error ? `Not sent: ${error.message}` : `Sent to ${DEVICE_ID}: ${JSON.stringify(reading)}`);
    client.end();
  });
});

client.on("error", (error) => {
  console.error(`Broker error: ${error.message}`);
  process.exitCode = 1;
  client.end();
});
