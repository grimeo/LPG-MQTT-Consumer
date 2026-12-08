import mqtt from "mqtt";
import { env } from "../config/env";
import { handleConnection } from "../handlers/connection";
import { handleTelemetry } from "../handlers/telemetry";

const TOPICS = ["smartlpg/v1/devices/+/telemetry", "smartlpg/v1/devices/+/connection"];
const TOPIC = /^smartlpg\/v1\/devices\/([A-Za-z0-9_-]{1,64})\/(telemetry|connection)$/;
const handlers = { telemetry: handleTelemetry, connection: handleConnection };

/** Never throws, so every message is acknowledged afterwards. */
async function route(topic: string, payload: Buffer | string) {
  const match = TOPIC.exec(topic);
  if (!match) {
    console.warn(`Ignored message on unexpected topic: ${topic}`);
    return;
  }
  const [, deviceId, kind] = match as unknown as [string, string, keyof typeof handlers];

  let json: unknown;
  try {
    // Windows tools may prepend a UTF-8 BOM.
    json = JSON.parse(payload.toString().replace(/^﻿/, ""));
  } catch {
    console.warn(`[${deviceId}] ${kind} rejected:invalid-json`);
    return;
  }

  try {
    await handlers[kind](deviceId, json);
  } catch (error) {
    console.error(`[${deviceId}] ${kind} failed:`, error);
  }
}

export function startMqtt() {
  const client = mqtt.connect(env.mqttBrokerUrl, {
    clientId: env.mqttClientId,
    username: env.mqttUsername,
    password: env.mqttPassword,
    protocolVersion: 4, // MQTT 3.1.1
    clean: false, // the broker queues QoS 1 messages while the worker is down
    reconnectPeriod: 3000,
  });

  // mqtt.js sends the PUBACK only after this callback, so a message is acknowledged once it is saved.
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
}
