
import { handleTelemetry } from "../handlers/telemetry.ts";
import { handleStatus } from "../handlers/status.ts";
import { handleEvents } from "../handlers/events.ts";
import { handleCommandAck } from "../handlers/command-ack.ts";

export function dispatch(topic: string, message: Buffer) {
  const parts = topic.split("/");

  if (
    parts.length !== 5 ||
    parts[0] !== "smartlpg" ||
    parts[1] !== "v1" ||
    parts[2] !== "devices" ||
    !parts[3] ||
    !/^[a-zA-Z0-9_-]+$/.test(parts[3])
  ) {
    console.warn("Invalid topic:", topic);
    return;
  }

  const [, , , deviceId, type] = parts;
  const payload = message.toString();

  let handler: (deviceId: string, payload: string) => unknown;

  switch (type) {
    case "telemetry":
      handler = handleTelemetry;
      break;
    case "status":
      handler = handleStatus;
      break;
    case "events":
      handler = handleEvents;
      break;
    case "command-acks":
      handler = handleCommandAck;
      break;
    default:
      console.warn("Unknown topic:", topic);
      return;
  }

  Promise.resolve(handler(deviceId, payload)).catch((error) => {
    console.error(`Handler failed for ${topic}:`, error);
  });
}
