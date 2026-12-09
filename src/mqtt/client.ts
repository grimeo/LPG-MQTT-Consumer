import mqtt from "mqtt";
import { env } from "../config/env";
import { handleConnection } from "../handlers/connection";
import { handleTelemetry } from "../handlers/telemetry";
import { errorFields, logger } from "../logger";

const TOPICS = ["smartlpg/v1/devices/+/telemetry", "smartlpg/v1/devices/+/connection"];
const TOPIC = /^smartlpg\/v1\/devices\/([A-Za-z0-9_-]{1,64})\/(telemetry|connection)$/;
const handlers = { telemetry: handleTelemetry, connection: handleConnection };

/** Never throws, so every message is acknowledged afterwards. */
async function route(topic: string, payload: Buffer | string) {
  const match = TOPIC.exec(topic);
  if (!match) {
    logger.warn("ignored topic", { topic });
    return;
  }
  const [, deviceId, kind] = match as unknown as [string, string, keyof typeof handlers];
  logger.info(`${kind} received`, { deviceId });

  let json: unknown;
  try {
    // Windows tools may prepend a UTF-8 BOM.
    json = JSON.parse(payload.toString().replace(/^﻿/, ""));
  } catch {
    logger.warn(`${kind} rejected`, { deviceId, reason: "invalid-json" });
    return;
  }

  try {
    await handlers[kind](deviceId, json);
  } catch (error) {
    logger.error(`${kind} failed`, { deviceId, ...errorFields(error) });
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
    logger.info("MQTT connected", { sessionPresent: connack.sessionPresent });
    client.subscribe(TOPICS, { qos: 1 }, (error) => {
      if (error) logger.error("MQTT subscribe failed", errorFields(error));
      else logger.info("MQTT subscribed", { topics: TOPICS });
    });
  });
  client.on("reconnect", () => logger.info("MQTT reconnecting"));
  client.on("offline", () => logger.warn("MQTT broker unreachable"));
  client.on("error", (error) => logger.error("MQTT error", errorFields(error)));

  const shutdown = (signal: string) => {
    logger.info("shutting down", { signal });
    client.end(false, {}, () => process.exit(0));
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}
