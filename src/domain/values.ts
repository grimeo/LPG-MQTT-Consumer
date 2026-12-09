import type { Weight } from "../contract/payload";

const TARE_G = 220;
const CAPACITY_G = 500;

export type StoredWeight = Weight & { lpgG?: number; grossG?: number; percent?: number };

export function weightValues(weight: Weight): StoredWeight {
  if (weight.totalKg === undefined) return { ...weight };
  const lpgG = Math.round(weight.totalKg * 1000);
  const percent = Math.min(100, Math.round((lpgG / CAPACITY_G) * 1000) / 10);
  return { ...weight, lpgG, grossG: lpgG + TARE_G, percent };
}
