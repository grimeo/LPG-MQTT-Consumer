import {
  CRITICAL_LPG_CLEAR_PERCENT,
  CRITICAL_LPG_PERCENT,
  CYLINDER_ABSENT_MARGIN_KG,
  LOW_LPG_CLEAR_PERCENT,
  LOW_LPG_PERCENT,
} from "../config/thresholds";
import type { DeviceStatus, Telemetry } from "../contract/telemetry";

// Pure alarm logic: no Firestore, no I/O.

export type LpgLevel = "normal" | "low" | "critical";

/** What the worker has already raised, so an alarm fires once per change. */
export type AlarmState = { lpg: LpgLevel; gasLeak: boolean };

export const INITIAL_ALARM_STATE: AlarmState = { lpg: "normal", gasLeak: false };

export type EventType = "low_lpg" | "critical_lpg" | "gas_leak" | "device_offline" | "device_online";
export type Severity = "info" | "warning" | "critical";

export type AlarmEvent = { type: EventType; severity: Severity; title: string; message: string };

export type CylinderConfig = { name: string; capacityKg: number; tareWeightKg: number };

const LEVEL_RANK: Record<LpgLevel, number> = { normal: 0, low: 1, critical: 2 };

const round = (value: number, decimals: number) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/** Net LPG (kg, 2 dp) and remaining % (1 dp), rounded like the frontend. */
export function lpgLevel(grossWeightKg: number, device: CylinderConfig) {
  const netKg = round(Math.max(0, grossWeightKg - device.tareWeightKg), 2);
  const percent = round(Math.min(100, Math.max(0, (netKg / device.capacityKg) * 100)), 1);
  return { netKg, percent };
}

/** Next LPG level. Escalates at the thresholds and de-escalates only past the clear margins. */
function nextLpgLevel(previous: LpgLevel, percent: number): LpgLevel {
  if (percent <= CRITICAL_LPG_PERCENT) return "critical";
  if (percent <= LOW_LPG_PERCENT) {
    return previous === "critical" && percent < CRITICAL_LPG_CLEAR_PERCENT ? "critical" : "low";
  }
  if (percent < LOW_LPG_CLEAR_PERCENT) return previous === "normal" ? "normal" : "low";
  return "normal";
}

export function evaluateTelemetry(
  previous: AlarmState,
  telemetry: Telemetry,
  device: CylinderConfig,
): { alarmState: AlarmState; events: AlarmEvent[] } {
  const events: AlarmEvent[] = [];
  const { grossWeightKg, stable } = telemetry.sensors.loadCell;

  let lpg = previous.lpg;
  const cylinderPresent = grossWeightKg >= device.tareWeightKg - CYLINDER_ABSENT_MARGIN_KG;

  if (stable && cylinderPresent) {
    const { netKg, percent } = lpgLevel(grossWeightKg, device);
    lpg = nextLpgLevel(previous.lpg, percent);

    if (LEVEL_RANK[lpg] > LEVEL_RANK[previous.lpg]) {
      events.push(lpg === "critical" ? criticalLpgEvent(percent, netKg) : lowLpgEvent(percent, netKg));
    }
  }

  const gasLeak = telemetry.sensors.mq6.status === "alarm";
  if (gasLeak && !previous.gasLeak) events.push(gasLeakEvent(device.name));

  return { alarmState: { lpg, gasLeak }, events };
}

/** Event for an online/offline transition, or null when the status did not change. */
export function statusEvent(
  previous: DeviceStatus | undefined,
  next: DeviceStatus,
  deviceName: string,
): AlarmEvent | null {
  if ((previous ?? "offline") === next) return null;

  return next === "online"
    ? {
        type: "device_online",
        severity: "info",
        title: "Device online",
        message: `${deviceName} is reporting again.`,
      }
    : {
        type: "device_offline",
        severity: "warning",
        title: "Device offline",
        message: `${deviceName} disconnected. Check its power and Wi-Fi.`,
      };
}

function lowLpgEvent(percent: number, netKg: number): AlarmEvent {
  return {
    type: "low_lpg",
    severity: "warning",
    title: "Low LPG",
    message: `LPG is at ${Math.round(percent)}% (${netKg.toFixed(1)} kg left). Plan a refill soon.`,
  };
}

function criticalLpgEvent(percent: number, netKg: number): AlarmEvent {
  return {
    type: "critical_lpg",
    severity: "critical",
    title: "Critical LPG level",
    message: `Only ${Math.round(percent)}% (${netKg.toFixed(1)} kg) left. Replace the cylinder now.`,
  };
}

function gasLeakEvent(deviceName: string): AlarmEvent {
  return {
    type: "gas_leak",
    severity: "critical",
    title: "Gas leak detected",
    message: `Gas detected at ${deviceName}. Close the cylinder valve, avoid flames and switches, and ventilate the area.`,
  };
}
