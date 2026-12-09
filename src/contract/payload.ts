export type GasStatus = "normal" | "alarm" | "unknown";
export type TiltStatus = "flat" | "tilted";
export type Connection = "online" | "offline";
export type LpgLevel = "normal" | "low" | "critical";
export type Weight = { totalKg?: number; level?: LpgLevel };

export type Reading = {
  sentAt: string;
  weight?: Weight;
  gas: { status: GasStatus };
  tilt?: { angleDeg: number; status: TiltStatus };
};

export type ParseResult<T> = { ok: true; data: T } | { ok: false; reason: string };

// Milliseconds are required so reading IDs (the sentAt string) sort by time.
const SENT_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const EARLIEST_SENT_AT_MS = Date.UTC(2024, 0, 1);
const MAX_CLOCK_SKEW_MS = 5 * 60_000;
const GAS_STATUSES: readonly GasStatus[] = ["normal", "alarm", "unknown"];
const TILT_STATUSES: readonly TiltStatus[] = ["flat", "tilted"];
const LEVELS: readonly LpgLevel[] = ["normal", "low", "critical"];

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNumberIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

function parseWeight(value: unknown): Weight | undefined {
  if (!isObject(value)) return undefined;
  const { totalKg, level } = value;
  if (totalKg !== undefined && !isNumberIn(totalKg, 0, Number.MAX_VALUE)) return undefined;
  if (level !== undefined && !LEVELS.includes(level as LpgLevel)) return undefined;
  if (totalKg === undefined && level === undefined) return undefined;

  const weight: Weight = {};
  if (totalKg !== undefined) weight.totalKg = totalKg;
  if (level !== undefined) weight.level = level as LpgLevel;
  return weight;
}

const isGas = (value: unknown): value is { status: GasStatus } =>
  isObject(value) && GAS_STATUSES.includes(value.status as GasStatus);

const isTilt = (value: unknown): value is { angleDeg: number; status: TiltStatus } =>
  isObject(value) && isNumberIn(value.angleDeg, 0, 180) && TILT_STATUSES.includes(value.status as TiltStatus);

export function parseReading(input: unknown, now = Date.now()): ParseResult<Reading> {
  if (!isObject(input)) return fail("payload");
  const { sentAt, weight, gas, tilt } = input;

  if (typeof sentAt !== "string" || !SENT_AT.test(sentAt)) return fail("sentAt");
  const sentAtMs = Date.parse(sentAt);
  if (!Number.isFinite(sentAtMs)) return fail("sentAt");
  if (sentAtMs < EARLIEST_SENT_AT_MS) return fail("sentAt-clock-not-synced");
  if (sentAtMs > now + MAX_CLOCK_SKEW_MS) return fail("sentAt-in-future");

  const readingWeight = parseWeight(weight);
  if (weight !== undefined && !readingWeight) return fail("weight");
  if (!isGas(gas)) return fail("gas");
  if (tilt !== undefined && !isTilt(tilt)) return fail("tilt");

  const reading: Reading = { sentAt, gas: { status: gas.status } };
  if (readingWeight) reading.weight = readingWeight;
  if (isTilt(tilt)) reading.tilt = { angleDeg: tilt.angleDeg, status: tilt.status };
  return { ok: true, data: reading };
}

export function parseConnection(input: unknown): ParseResult<Connection> {
  if (!isObject(input)) return fail("payload");
  const { connection } = input;
  return connection === "online" || connection === "offline" ? { ok: true, data: connection } : fail("connection");
}
