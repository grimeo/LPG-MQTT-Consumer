import mqtt from "mqtt";

export const client = mqtt.connect(
  process.env.MQTT_BROKER_URL!,
  {
    clientId: process.env.MQTT_CLIENT_ID,
    username: process.env.MQTT_USERNAME || undefined,
    password: process.env.MQTT_PASSWORD || undefined,
    protocolVersion: 4,
    reconnectPeriod: 3000,
  }
);

client.on("connect", () => {
  console.log("Connected to MQTT broker.");
});

client.on("error", (error) => {
  console.error("MQTT error:", error.message);
});

client.on("reconnect", () => {
  console.log("Reconnecting to MQTT broker...");
});