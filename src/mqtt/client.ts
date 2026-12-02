import mqtt from "mqtt";
import { env } from "../config/env";
import { route } from "./router";

const TOPICS = ["smartlpg/v1/devices/+/telemetry", "smartlpg/v1/devices/+/status"];

export function startMqtt() {
  const client = mqtt.connect(env.mqttBrokerUrl, {
    clientId: env.mqttClientId,
    username: env.mqttUsername,
    password: env.mqttPassword,
    protocolVersion: 4, // MQTT 3.1.1
    clean: false, // broker queues QoS 1 messages while the worker is down
    reconnectPeriod: 3000,
  });

  // mqtt.js sends the PUBACK only after this callback runs, so a message is
  // acknowledged after it is saved. Messages are processed one at a time, in order.
  client.handleMessage = (packet, callback) => {
    route(packet.topic, packet.payload).finally(() => callback());
  };

  client.on("connect", (connack) => {
    console.log(`Connected to MQTT broker (session present: ${connack.sessionPresent}).`);
    client.subscribe(TOPICS, { qos: 1 }, (error) => {
      if (error) console.error("Subscription failed:", error.message);
      else console.log(`Subscribed: ${TOPICS.join(", ")}`);
    });
  });

  client.on("reconnect", () => console.log("Reconnecting to MQTT broker..."));
  client.on("offline", () => console.warn("MQTT broker unreachable."));
  client.on("error", (error) => console.error("MQTT error:", error.message));

  const shutdown = (signal: string) => {
    console.log(`${signal} received, closing MQTT connection...`);
    client.end(false, {}, () => process.exit(0));
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  return client;
}
