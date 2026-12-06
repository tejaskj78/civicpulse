/**
 * Pure geographic helpers used by the map endpoint and realtime rooms.
 * No database or framework imports here, so everything is unit-testable.
 */

export interface BBox {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** A longitude interval that never crosses the antimeridian (west <= east). */
export interface LngRange {
  west: number;
  east: number;
}

/**
 * Normalise any longitude into [-180, 180].
 * Google Maps can report e.g. 190 when the user drags past the date line.
 */
export function normalizeLng(lng: number): number {
  if (lng >= -180 && lng <= 180) return lng;
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  // ((x % 360) + 360) % 360 maps 180 → -180; keep +180 when input was positive.
  return wrapped === -180 && lng > 0 ? 180 : wrapped;
}

/**
 * Split a viewport's longitude span into 1 or 2 non-wrapping ranges.
 *
 * - west <= east: a normal viewport → one range.
 * - west > east: the viewport crosses the antimeridian (e.g. Fiji, west=170,
 *   east=-170) → two ranges [west,180] and [-180,east].
 * - A span that covers the whole world collapses to [-180,180].
 */
export function splitLngRanges(west: number, east: number, worldWide = false): LngRange[] {
  if (worldWide) return [{ west: -180, east: 180 }];
  const w = normalizeLng(west);
  const e = normalizeLng(east);
  if (w <= e) return [{ west: w, east: e }];
  return [
    { west: w, east: 180 },
    { west: -180, east: e },
  ];
}

export function bboxContains(b: BBox, lat: number, lng: number): boolean {
  if (lat < b.south || lat > b.north) return false;
  return splitLngRanges(b.west, b.east).some((r) => lng >= r.west && lng <= r.east);
}

/**
 * Size (degrees) of an aggregation grid cell at a zoom level, chosen so one
 * cell is roughly 64 screen pixels wide. Google tiles are 256px and the world
 * is 256 * 2^zoom px wide.
 */
export function gridCellDegrees(zoom: number): number {
  const z = Math.max(0, Math.min(22, Math.floor(zoom)));
  const degreesPerPixel = 360 / (256 * 2 ** z);
  return degreesPerPixel * 64;
}

/** Fixed zoom used for realtime "tile rooms". ~150km tiles. */
export const REALTIME_TILE_ZOOM = 8;
/** If a viewport would need more tile rooms than this, join the world room. */
export const MAX_TILE_ROOMS = 64;
export const WORLD_ROOM = "geo:world";

/** Web-Mercator slippy-map tile x/y for a point. */
export function tileFor(lat: number, lng: number, zoom = REALTIME_TILE_ZOOM): { x: number; y: number } {
  const n = 2 ** zoom;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.min(n - 1, Math.floor(((normalizeLng(lng) + 180) / 360) * n));
  const y = Math.min(
    n - 1,
    Math.max(0, Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)),
  );
  return { x, y };
}

export function tileRoom(lat: number, lng: number): string {
  const { x, y } = tileFor(lat, lng);
  return `geo:${REALTIME_TILE_ZOOM}:${x}:${y}`;
}

/** Every tile room covering a viewport, or just the world room if too many. */
export function roomsForBBox(b: BBox): string[] {
  const nw = tileFor(b.north, 0);
  const se = tileFor(b.south, 0);
  const rows = se.y - nw.y + 1;
  const ranges = splitLngRanges(b.west, b.east);
  const cols: number[] = [];
  for (const r of ranges) {
    const x0 = tileFor(0, r.west).x;
    const x1 = tileFor(0, r.east).x;
    for (let x = x0; x <= x1; x++) cols.push(x);
  }
  if (rows * cols.length > MAX_TILE_ROOMS) return [WORLD_ROOM];
  const rooms: string[] = [];
  for (let y = nw.y; y <= se.y; y++) {
    for (const x of cols) rooms.push(`geo:${REALTIME_TILE_ZOOM}:${x}:${y}`);
  }
  return rooms;
}
