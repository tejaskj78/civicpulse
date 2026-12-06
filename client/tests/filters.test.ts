import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS, activeFilterCount, filtersKey, filtersToParams, matchesFilters, sinceFor } from "../src/lib/filters";
import type { MapPoint } from "../src/types";

const p: MapPoint = { id: "1", lat: 1, lng: 1, category: "POTHOLE", status: "SUBMITTED", severity: "HIGH", departmentId: "d1", createdAt: "2026-12-01T00:00:00Z" };
const now = Date.parse("2026-12-06T12:00:00Z");

describe("filters", () => {
  it("serializes sorted, stable params", () => {
    expect(filtersToParams({ ...EMPTY_FILTERS, categories: ["GARBAGE", "POTHOLE"], statuses: ["RESOLVED"], date: "7d" }, now)).toEqual({
      category: "GARBAGE,POTHOLE",
      status: "RESOLVED",
      since: "2026-11-29T12:00:00.000Z",
    });
    expect(filtersToParams(EMPTY_FILTERS)).toEqual({});
  });
  it("keys ignore selection order", () => {
    expect(filtersKey({ ...EMPTY_FILTERS, categories: ["GARBAGE", "POTHOLE"] })).toBe(filtersKey({ ...EMPTY_FILTERS, categories: ["POTHOLE", "GARBAGE"] }));
  });
  it("counts active filters", () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, severities: ["LOW"], departmentId: "x", date: "24h" })).toBe(3);
  });
  it("matches realtime points like the server would", () => {
    expect(matchesFilters(p, EMPTY_FILTERS, now)).toBe(true);
    expect(matchesFilters(p, { ...EMPTY_FILTERS, categories: ["GARBAGE"] }, now)).toBe(false);
    expect(matchesFilters(p, { ...EMPTY_FILTERS, statuses: ["SUBMITTED"], severities: ["HIGH"] }, now)).toBe(true);
    expect(matchesFilters(p, { ...EMPTY_FILTERS, departmentId: "d2" }, now)).toBe(false);
    expect(matchesFilters(p, { ...EMPTY_FILTERS, date: "24h" }, now)).toBe(false);
    expect(matchesFilters(p, { ...EMPTY_FILTERS, date: "7d" }, now)).toBe(true);
  });
  it("rounds 'since' to the minute", () => {
    expect(sinceFor("24h", Date.parse("2026-12-06T12:00:42.5Z"))!.toISOString()).toBe("2026-12-05T12:00:00.000Z");
  });
});
