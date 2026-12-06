/**
 * Cache of map responses keyed by filter set. A cached response can serve a
 * new viewport when its (padded) bbox fully contains the viewport and:
 *  - it is in "points" mode: the server returned *every* matching issue for
 *    that area, so it is valid at any zoom, or
 *  - it is in "aggregate" mode at the same integer zoom (cells depend on zoom).
 */
import type { BBox, MapPoint, MapResponse } from "../types";
import { bboxContainsBBox, bboxContainsPoint } from "./geo";

export interface CacheEntry {
  filtersKey: string;
  zoom: number;
  bbox: BBox;
  response: MapResponse;
  fetchedAt: number;
  /** Set when realtime events made aggregate counts outdated. */
  stale: boolean;
}

export class ViewportCache {
  private entries: CacheEntry[] = [];

  constructor(
    private readonly maxEntries = 24,
    private readonly ttlMs = 60_000,
  ) {}

  find(filtersKey: string, view: BBox, zoom: number, now = Date.now()): CacheEntry | null {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i]!;
      if (e.filtersKey !== filtersKey || e.stale) continue;
      if (now - e.fetchedAt > this.ttlMs) continue;
      if (!bboxContainsBBox(e.bbox, view)) continue;
      if (e.response.mode === "aggregate" && Math.floor(e.zoom) !== Math.floor(zoom)) continue;
      // LRU bump
      this.entries.splice(i, 1);
      this.entries.push(e);
      return e;
    }
    return null;
  }

  put(entry: Omit<CacheEntry, "stale">): CacheEntry {
    const full = { ...entry, stale: false };
    this.entries.push(full);
    while (this.entries.length > this.maxEntries) this.entries.shift();
    return full;
  }

  /**
   * Apply a realtime create/update. Points entries covering the location get
   * the issue upserted (or removed if it no longer matches the filters);
   * aggregate entries are marked stale so they get refetched.
   * Returns the entries that changed.
   */
  applyRealtime(point: MapPoint, currentKey: string, matchesCurrent: boolean): CacheEntry[] {
    const changed: CacheEntry[] = [];
    for (const e of this.entries) {
      if (!bboxContainsPoint(e.bbox, point.lat, point.lng)) continue;
      // Entries for other filter sets: we can't evaluate them cheaply → refetch later.
      if (e.response.mode === "aggregate" || e.filtersKey !== currentKey) {
        if (!e.stale) {
          e.stale = true;
          changed.push(e);
        }
        continue;
      }
      const idx = e.response.points.findIndex((p) => p.id === point.id);
      let points: MapPoint[];
      if (matchesCurrent && idx >= 0) points = e.response.points.map((p, i) => (i === idx ? point : p));
      else if (matchesCurrent) points = [point, ...e.response.points];
      else if (idx >= 0) points = e.response.points.filter((_, i) => i !== idx);
      else continue;
      e.response = { ...e.response, points, total: points.length };
      changed.push(e);
    }
    return changed;
  }

  clear(): void {
    this.entries = [];
  }

  get size(): number {
    return this.entries.length;
  }
}
