
import { client } from "./client";
import { dispatch } from "./dispatcher";

const topics = [
  "smartlpg/v1/devices/+/telemetry",
  "smartlpg/v1/devices/+/status",
  "smartlpg/v1/devices/+/events",
  "smartlpg/v1/devices/+/command-acks",
];

client.on("connect", () => {
  client.subscribe(topics, { qos: 1 }, (error, granted) => {
    if (error) {
      console.error("Subscription failed:", error.message);
      return;
    }

    console.log("Subscriptions:", granted);
  });
});

client.on("message", (topic, message) => {
  dispatch(topic, message);
});
