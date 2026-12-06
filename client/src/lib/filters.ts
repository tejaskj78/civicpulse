import type { DatePreset, Filters, MapPoint } from "../types";

export const EMPTY_FILTERS: Filters = {
  categories: [],
  statuses: [],
  severities: [],
  departmentId: null,
  date: "all",
};

const PRESET_MS: Record<Exclude<DatePreset, "all">, number> = {
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
  "90d": 90 * 86_400_000,
};

/** Start of the date window, rounded down to the minute so request URLs stay cacheable. */
export function sinceFor(preset: DatePreset, now = Date.now()): Date | null {
  if (preset === "all") return null;
  const t = now - PRESET_MS[preset];
  return new Date(Math.floor(t / 60_000) * 60_000);
}

export function filtersToParams(f: Filters, now = Date.now()): Record<string, string> {
  const p: Record<string, string> = {};
  if (f.categories.length) p.category = [...f.categories].sort().join(",");
  if (f.statuses.length) p.status = [...f.statuses].sort().join(",");
  if (f.severities.length) p.severity = [...f.severities].sort().join(",");
  if (f.departmentId) p.departmentId = f.departmentId;
  const since = sinceFor(f.date, now);
  if (since) p.since = since.toISOString();
  return p;
}

/** Stable identity of a filter set (date preset, not timestamp). */
export function filtersKey(f: Filters): string {
  return JSON.stringify([
    [...f.categories].sort(),
    [...f.statuses].sort(),
    [...f.severities].sort(),
    f.departmentId,
    f.date,
  ]);
}

export function activeFilterCount(f: Filters): number {
  return f.categories.length + f.statuses.length + f.severities.length + (f.departmentId ? 1 : 0) + (f.date !== "all" ? 1 : 0);
}

/** Client-side check used for realtime events, mirroring the server filters. */
export function matchesFilters(p: MapPoint, f: Filters, now = Date.now()): boolean {
  if (f.categories.length && !f.categories.includes(p.category)) return false;
  if (f.statuses.length && !f.statuses.includes(p.status)) return false;
  if (f.severities.length && !f.severities.includes(p.severity)) return false;
  if (f.departmentId && p.departmentId !== f.departmentId) return false;
  const since = sinceFor(f.date, now);
  if (since && new Date(p.createdAt) < since) return false;
  return true;
}
