import { handleStatus } from "../handlers/status";
import { handleTelemetry } from "../handlers/telemetry";

const TOPIC = /^smartlpg\/v1\/devices\/([A-Za-z0-9_-]{1,64})\/(telemetry|status)$/;

/** Routes one MQTT message. Never throws, so the message is always acknowledged afterwards. */
export async function route(topic: string, payload: Buffer | string) {
  const match = TOPIC.exec(topic);
  if (!match) {
    console.warn(`Ignored message on unexpected topic: ${topic}`);
    return;
  }

  const [, deviceId, type] = match as unknown as [string, string, "telemetry" | "status"];

  // Strip a UTF-8 BOM (Windows tools add one) before parsing.
  const text = payload.toString().replace(/^﻿/, "");

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    console.warn(`[${deviceId}] ${type} rejected:invalid-json`);
    return;
  }

  try {
    if (type === "telemetry") await handleTelemetry(deviceId, json);
    else await handleStatus(deviceId, json);
  } catch (error) {
    console.error(`[${deviceId}] ${type} failed:`, error);
  }
}
