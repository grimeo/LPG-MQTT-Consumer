import { expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import winston from "winston";
import { errorFields, logger } from "./logger";

test("a line carries timestamp, level, message, service and fields", () => {
  const lines: Record<string, unknown>[] = [];
  const stream = new PassThrough();
  stream.on("data", (chunk) => lines.push(JSON.parse(chunk.toString())));
  logger.add(new winston.transports.Stream({ stream, format: winston.format.json() }));

  logger.info("telemetry", { deviceId: "d1", result: "saved" });

  expect(lines[0]).toMatchObject({ level: "info", message: "telemetry", service: "lpg-worker", deviceId: "d1", result: "saved" });
  expect(typeof lines[0]!.timestamp).toBe("string");
});

test("errorFields keeps message and stack of an Error", () => {
  const fields = errorFields(new Error("boom"));
  expect(fields.error).toBe("boom");
  expect(fields.stack).toContain("boom");
});

test("errorFields turns a non-Error into a string", () => {
  expect(errorFields("boom")).toEqual({ error: "boom" });
});
