// Alarm limits. LPG percentages match lpg-frontend/src/config/constants.js.

/** Level at or below this % raises low_lpg. */
export const LOW_LPG_PERCENT = 20;
/** A low alarm clears only once the level is back at or above this %. */
export const LOW_LPG_CLEAR_PERCENT = 25;

/** Level at or below this % raises critical_lpg. */
export const CRITICAL_LPG_PERCENT = 10;
/** A critical alarm drops back to low only at or above this %. */
export const CRITICAL_LPG_CLEAR_PERCENT = 15;

/** Gross weight below (tare − margin) means no cylinder on the scale: LPG is not evaluated. */
export const CYLINDER_ABSENT_MARGIN_KG = 1;

/** Reject telemetry whose sentAt is further ahead of the worker clock than this. */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

/** Reject telemetry dated before this: the ESP32 clock is not synced via NTP yet. */
export const MIN_VALID_SENT_AT_MS = Date.UTC(2024, 0, 1);
