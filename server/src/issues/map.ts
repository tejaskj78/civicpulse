/**
 * GET /api/v1/issues/map – viewport-based issue retrieval.
 *
 * Strategy
 * 1. Validate the bbox + filters (zod).
 * 2. One cheap GROUP BY status query → total + per-status counts for the
 *    viewport (also feeds the analytics strip in the UI).
 * 3. If total ≤ the zoom-dependent point limit → return compact points.
 *    Otherwise → return grid-aggregated cells (count + centroid), so a
 *    zoomed-out view never ships thousands of rows.
 *
 * The bbox uses the B-tree index on (latitude, longitude). Viewports that
 * cross the antimeridian are split into two longitude ranges.
 */
import { z } from "zod";
import { config } from "../config.js";
import type { Db } from "../db.js";
import { Prisma, IssueCategory, IssueSeverity, IssueStatus } from "../generated/prisma/client.js";
import { gridCellDegrees, splitLngRanges } from "../geo.js";

const csvEnum = <T extends Record<string, string>>(e: T) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return undefined;
      const allowed = new Set(Object.values(e));
      const parts = [...new Set(v.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))];
      for (const p of parts) {
        if (!allowed.has(p)) {
          ctx.addIssue({ code: "custom", message: `Unknown value "${p}"` });
          return z.NEVER;
        }
      }
      return parts.length ? (parts as T[keyof T][]) : undefined;
    });

const lat = z.coerce.number().min(-90).max(90);
const lng = z.coerce.number().min(-360).max(360); // Maps can report >180 near the date line

export const mapQuerySchema = z
  .object({
    north: lat,
    south: lat,
    east: lng,
    west: lng,
    zoom: z.coerce.number().min(0).max(22),
    category: csvEnum(IssueCategory),
    status: csvEnum(IssueStatus),
    severity: csvEnum(IssueSeverity),
    departmentId: z.string().min(1).max(64).optional(),
    since: z.coerce.date().optional(),
    until: z.coerce.date().optional(),
  })
  .refine((q) => q.south <= q.north, { message: "south must be <= north", path: ["south"] })
  .refine((q) => !q.since || !q.until || q.since <= q.until, { message: "since must be <= until", path: ["since"] });

export type MapQuery = z.infer<typeof mapQuerySchema>;

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  category: IssueCategory;
  status: IssueStatus;
  severity: IssueSeverity;
  departmentId: string | null;
  createdAt: string;
}

export interface MapCell {
  key: string;
  lat: number;
  lng: number;
  count: number;
  critical: number;
}

export interface MapResponse {
  mode: "points" | "aggregate";
  total: number;
  statusCounts: Partial<Record<IssueStatus, number>>;
  points: MapPoint[];
  cells: MapCell[];
  cellSizeDeg: number | null;
  limit: number;
  bbox: { north: number; south: number; east: number; west: number };
  tookMs: number;
}

export function pointLimitForZoom(zoom: number): number {
  if (zoom >= 12) return config.map.pointLimitHighZoom;
  if (zoom >= 8) return config.map.pointLimitMidZoom;
  return config.map.pointLimitLowZoom;
}

/** Does the viewport span (nearly) the whole world horizontally? */
function isWorldWide(q: MapQuery): boolean {
  return Math.abs(q.east - q.west) >= 360;
}

export function buildWhere(q: MapQuery): Prisma.Sql {
  const ranges = splitLngRanges(q.west, q.east, isWorldWide(q));
  const lngSql = Prisma.join(
    ranges.map((r) => Prisma.sql`("longitude" BETWEEN ${r.west} AND ${r.east})`),
    " OR ",
  );
  const parts: Prisma.Sql[] = [
    Prisma.sql`"latitude" BETWEEN ${q.south} AND ${q.north}`,
    Prisma.sql`(${lngSql})`,
  ];
  if (q.category) parts.push(Prisma.sql`"category" = ANY(${q.category}::"IssueCategory"[])`);
  if (q.status) parts.push(Prisma.sql`"status" = ANY(${q.status}::"IssueStatus"[])`);
  if (q.severity) parts.push(Prisma.sql`"severity" = ANY(${q.severity}::"IssueSeverity"[])`);
  if (q.departmentId) parts.push(Prisma.sql`"departmentId" = ${q.departmentId}`);
  if (q.since) parts.push(Prisma.sql`"createdAt" >= ${q.since}`);
  if (q.until) parts.push(Prisma.sql`"createdAt" <= ${q.until}`);
  return Prisma.join(parts, " AND ");
}

export async function queryMap(db: Db, q: MapQuery): Promise<MapResponse> {
  const started = performance.now();
  const where = buildWhere(q);

  const counts = await db.$queryRaw<{ status: IssueStatus; n: bigint }[]>`
    SELECT "status", COUNT(*)::bigint AS n FROM "Issue" WHERE ${where} GROUP BY "status"`;
  const statusCounts: Partial<Record<IssueStatus, number>> = {};
  let total = 0;
  for (const row of counts) {
    statusCounts[row.status] = Number(row.n);
    total += Number(row.n);
  }

  const limit = pointLimitForZoom(q.zoom);
  const base = {
    total,
    statusCounts,
    limit,
    bbox: { north: q.north, south: q.south, east: q.east, west: q.west },
  };

  if (total <= limit) {
    const rows = await db.$queryRaw<
      { id: string; latitude: number; longitude: number; category: IssueCategory; status: IssueStatus; severity: IssueSeverity; departmentId: string | null; createdAt: Date }[]
    >`SELECT "id", "latitude", "longitude", "category", "status", "severity", "departmentId", "createdAt"
      FROM "Issue" WHERE ${where} ORDER BY "createdAt" DESC LIMIT ${limit}`;
    return {
      ...base,
      mode: "points",
      points: rows.map((r) => ({
        id: r.id,
        lat: r.latitude,
        lng: r.longitude,
        category: r.category,
        status: r.status,
        severity: r.severity,
        departmentId: r.departmentId,
        createdAt: r.createdAt.toISOString(),
      })),
      cells: [],
      cellSizeDeg: null,
      tookMs: Math.round(performance.now() - started),
    };
  }

  const cell = gridCellDegrees(q.zoom);
  const rows = await db.$queryRaw<{ gy: number; gx: number; n: bigint; critical: bigint; lat: number; lng: number }[]>`
    SELECT FLOOR("latitude" / ${cell})::int AS gy,
           FLOOR("longitude" / ${cell})::int AS gx,
           COUNT(*)::bigint AS n,
           COUNT(*) FILTER (WHERE "severity" = 'CRITICAL')::bigint AS critical,
           AVG("latitude") AS lat,
           AVG("longitude") AS lng
    FROM "Issue" WHERE ${where}
    GROUP BY gy, gx
    ORDER BY n DESC
    LIMIT ${config.map.maxCells}`;

  return {
    ...base,
    mode: "aggregate",
    points: [],
    cells: rows.map((r) => ({
      key: `${q.zoom | 0}:${r.gy}:${r.gx}`,
      lat: Number(r.lat),
      lng: Number(r.lng),
      count: Number(r.n),
      critical: Number(r.critical),
    })),
    cellSizeDeg: cell,
    tookMs: Math.round(performance.now() - started),
  };
}
