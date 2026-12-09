import winston from "winston";

const { colorize, combine, json, printf, timestamp } = winston.format;

const readable = combine(
  colorize(),
  printf(({ timestamp, level, message, service: _service, ...fields }) => `${timestamp} ${level} ${message} ${JSON.stringify(fields)}`),
);

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL ?? "info",
  defaultMeta: { service: "lpg-worker" },
  format: timestamp(),
  transports: [
    new winston.transports.Console({
      format: process.env.NODE_ENV === "production" ? json() : readable,
      silent: process.env.NODE_ENV === "test",
    }),
  ],
});

export function errorFields(error: unknown): { error: string; stack?: string } {
  return error instanceof Error ? { error: error.message, stack: error.stack } : { error: String(error) };
}
