function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${name}.`);
  return value;
}

function optional(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export const env = {
  mqttBrokerUrl: required("MQTT_BROKER_URL"),
  // Fixed ID so the broker keeps this worker's session (clean: false) across restarts.
  mqttClientId: required("MQTT_CLIENT_ID"),
  mqttUsername: optional("MQTT_USERNAME"),
  mqttPassword: optional("MQTT_PASSWORD"),
};
