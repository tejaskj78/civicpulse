import { describe, expect, it } from "vitest";
import { ViewportCache } from "../src/lib/viewportCache";
import type { MapPoint, MapResponse } from "../src/types";

const pt = (id: string, lat = 12.95, lng = 77.6, status: MapPoint["status"] = "SUBMITTED"): MapPoint => ({
  id, lat, lng, category: "POTHOLE", status, severity: "LOW", departmentId: null, createdAt: "2026-12-01T00:00:00Z",
});
const resp = (mode: "points" | "aggregate", points: MapPoint[] = []): MapResponse => ({
  mode, total: points.length, statusCounts: {}, points, cells: [], cellSizeDeg: null, limit: 3000,
  bbox: { north: 0, south: 0, east: 0, west: 0 }, tookMs: 1,
});
const big = { north: 13.1, south: 12.8, east: 77.8, west: 77.4 };
const small = { north: 13.0, south: 12.9, east: 77.7, west: 77.5 };

describe("ViewportCache", () => {
  it("serves a contained viewport from a points entry at any zoom", () => {
    const c = new ViewportCache();
    c.put({ filtersKey: "k", zoom: 12, bbox: big, response: resp("points"), fetchedAt: 0 });
    expect(c.find("k", small, 15, 1000)).not.toBeNull();
    expect(c.find("other", small, 15, 1000)).toBeNull();
    expect(c.find("k", { ...small, north: 13.5 }, 15, 1000)).toBeNull();
  });
  it("only reuses aggregate entries at the same integer zoom", () => {
    const c = new ViewportCache();
    c.put({ filtersKey: "k", zoom: 10.4, bbox: big, response: resp("aggregate"), fetchedAt: 0 });
    expect(c.find("k", small, 10.9, 1000)).not.toBeNull();
    expect(c.find("k", small, 11, 1000)).toBeNull();
  });
  it("expires entries", () => {
    const c = new ViewportCache(10, 60_000);
    c.put({ filtersKey: "k", zoom: 12, bbox: big, response: resp("points"), fetchedAt: 0 });
    expect(c.find("k", small, 12, 61_000)).toBeNull();
  });
  it("evicts least-recently-used entries", () => {
    const c = new ViewportCache(2);
    c.put({ filtersKey: "a", zoom: 12, bbox: big, response: resp("points"), fetchedAt: 0 });
    c.put({ filtersKey: "b", zoom: 12, bbox: big, response: resp("points"), fetchedAt: 0 });
    c.find("a", small, 12, 1);
    c.put({ filtersKey: "c", zoom: 12, bbox: big, response: resp("points"), fetchedAt: 0 });
    expect(c.find("a", small, 12, 1)).not.toBeNull();
    expect(c.find("b", small, 12, 1)).toBeNull();
  });
  it("upserts realtime points without duplicates", () => {
    const c = new ViewportCache();
    const e = c.put({ filtersKey: "k", zoom: 12, bbox: big, response: resp("points", [pt("1")]), fetchedAt: 0 });
    c.applyRealtime(pt("2"), "k", true);
    c.applyRealtime(pt("2"), "k", true);
    expect(e.response.points.map((p) => p.id)).toEqual(["2", "1"]);
    c.applyRealtime(pt("1", 12.95, 77.6, "RESOLVED"), "k", true);
    expect(e.response.points.find((p) => p.id === "1")!.status).toBe("RESOLVED");
  });
  it("removes points that stop matching the filters", () => {
    const c = new ViewportCache();
    const e = c.put({ filtersKey: "k", zoom: 12, bbox: big, response: resp("points", [pt("1")]), fetchedAt: 0 });
    c.applyRealtime(pt("1", 12.95, 77.6, "RESOLVED"), "k", false);
    expect(e.response.points).toEqual([]);
  });
  it("ignores events outside the entry and marks aggregates / other filters stale", () => {
    const c = new ViewportCache();
    const pts = c.put({ filtersKey: "k", zoom: 12, bbox: big, response: resp("points"), fetchedAt: 0 });
    const agg = c.put({ filtersKey: "k", zoom: 8, bbox: big, response: resp("aggregate"), fetchedAt: 0 });
    const other = c.put({ filtersKey: "z", zoom: 12, bbox: big, response: resp("points"), fetchedAt: 0 });
    expect(c.applyRealtime(pt("far", 28.6, 77.2), "k", true)).toEqual([]);
    const changed = c.applyRealtime(pt("x"), "k", true);
    expect(changed).toEqual([pts, agg, other]);
    expect(agg.stale && other.stale).toBe(true);
    // the stale aggregate is skipped; the complete points entry still serves
    expect(c.find("k", small, 8, 1)).toBe(pts);
    expect(c.find("z", small, 12, 1)).toBeNull();
  });
});
