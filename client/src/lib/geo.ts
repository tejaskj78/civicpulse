import type { BBox } from "../types";

export interface LngRange {
  west: number;
  east: number;
}

/** Same algorithm as server/src/geo.ts. */
export function normalizeLng(lng: number): number {
  if (lng >= -180 && lng <= 180) return lng;
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 && lng > 0 ? 180 : wrapped;
}

export function isWorldWide(b: BBox): boolean {
  return b.west === -180 && b.east === 180;
}

export function splitLngRanges(b: BBox): LngRange[] {
  if (isWorldWide(b)) return [{ west: -180, east: 180 }];
  const w = normalizeLng(b.west);
  const e = normalizeLng(b.east);
  if (w <= e) return [{ west: w, east: e }];
  return [
    { west: w, east: 180 },
    { west: -180, east: e },
  ];
}

export function bboxContainsPoint(b: BBox, lat: number, lng: number): boolean {
  if (lat < b.south || lat > b.north) return false;
  return splitLngRanges(b).some((r) => lng >= r.west && lng <= r.east);
}

/** True when `inner` lies completely within `outer` (date-line aware). */
export function bboxContainsBBox(outer: BBox, inner: BBox): boolean {
  if (inner.south < outer.south || inner.north > outer.north) return false;
  const outerRanges = splitLngRanges(outer);
  return splitLngRanges(inner).every((ir) => outerRanges.some((or) => ir.west >= or.west && ir.east <= or.east));
}

/** Longitude span in degrees, going east from west (date-line aware). */
export function lngSpan(b: BBox): number {
  if (isWorldWide(b)) return 360;
  const w = normalizeLng(b.west);
  const e = normalizeLng(b.east);
  return w <= e ? e - w : 360 - w + e;
}

/**
 * Grow a viewport by `ratio` of its size on every side, so small pans are
 * served from cache. Clamped to Web-Mercator latitudes; becomes world-wide
 * when it would wrap past 360°.
 */
export function padBBox(b: BBox, ratio: number): BBox {
  const latPad = (b.north - b.south) * ratio;
  const span = lngSpan(b);
  const lngPad = span * ratio;
  const north = Math.min(85.06, b.north + latPad);
  const south = Math.max(-85.06, b.south - latPad);
  if (span + 2 * lngPad >= 360) return { north, south, west: -180, east: 180 };
  return {
    north,
    south,
    west: normalizeLng(normalizeLng(b.west) - lngPad),
    east: normalizeLng(normalizeLng(b.east) + lngPad),
  };
}

/** Round outward to a grid so nearby viewports produce identical requests. */
export function snapBBox(b: BBox, step: number): BBox {
  if (isWorldWide(b)) {
    return { ...b, north: Math.min(85.06, Math.ceil(b.north / step) * step), south: Math.max(-85.06, Math.floor(b.south / step) * step) };
  }
  return {
    north: Math.min(85.06, Math.ceil(b.north / step) * step),
    south: Math.max(-85.06, Math.floor(b.south / step) * step),
    west: Math.max(-180, Math.floor(normalizeLng(b.west) / step) * step),
    east: Math.min(180, Math.ceil(normalizeLng(b.east) / step) * step),
  };
}
