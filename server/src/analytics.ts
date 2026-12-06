/**
 * GET /api/v1/analytics/summary?days=30 — aggregate numbers for the Analytics
 * page. Only counts leave the server, never individual reports.
 */
import { Router } from "express";
import { z } from "zod";
import type { Db } from "./db.js";

const querySchema = z.object({ days: z.coerce.number().int().min(7).max(365).default(30) });

export function analyticsRouter(db: Db): Router {
  const r = Router();
  r.get("/analytics/summary", async (req, res, next) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_query" });
      return;
    }
    const { days } = parsed.data;
    try {
      const [byStatus, byCategory, bySeverity, departments, deptRows, daily, resolution] = await Promise.all([
        db.issue.groupBy({ by: ["status"], _count: { _all: true } }),
        db.issue.groupBy({ by: ["category"], _count: { _all: true } }),
        db.issue.groupBy({ by: ["severity"], _count: { _all: true } }),
        db.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
        db.$queryRaw<{ departmentId: string | null; open: bigint; resolved: bigint }[]>`
          SELECT "departmentId",
                 COUNT(*) FILTER (WHERE "status" NOT IN ('RESOLVED','REJECTED'))::bigint AS open,
                 COUNT(*) FILTER (WHERE "status" = 'RESOLVED')::bigint AS resolved
          FROM "Issue" GROUP BY "departmentId"`,
        db.$queryRaw<{ day: Date; created: bigint; resolved: bigint }[]>`
          WITH days AS (
            SELECT generate_series(date_trunc('day', now()) - make_interval(days => ${days - 1}::int), date_trunc('day', now()), interval '1 day') AS day
          )
          SELECT d.day,
                 (SELECT COUNT(*) FROM "Issue" i WHERE i."createdAt" >= d.day AND i."createdAt" < d.day + interval '1 day')::bigint AS created,
                 (SELECT COUNT(*) FROM "Issue" i WHERE i."resolvedAt" >= d.day AND i."resolvedAt" < d.day + interval '1 day')::bigint AS resolved
          FROM days d ORDER BY d.day`,
        db.$queryRaw<{ median_hours: number | null; resolved_count: bigint }[]>`
          SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 3600.0) AS median_hours,
                 COUNT(*)::bigint AS resolved_count
          FROM "Issue" WHERE "resolvedAt" IS NOT NULL`,
      ]);

      const count = (rows: { _count: { _all: number } }[]) => rows.reduce((s, r) => s + r._count._all, 0);
      const total = count(byStatus);
      const statusCounts = Object.fromEntries(byStatus.map((r) => [r.status, r._count._all]));
      const resolved = statusCounts.RESOLVED ?? 0;
      const rejected = statusCounts.REJECTED ?? 0;
      const deptMap = new Map(deptRows.map((d) => [d.departmentId, d]));

      res.set("Cache-Control", "private, max-age=10");
      res.json({
        total,
        open: total - resolved - rejected,
        resolved,
        resolutionRate: total ? resolved / total : null,
        medianResolutionHours: resolution[0]?.median_hours !== null && resolution[0]?.median_hours !== undefined ? Number(resolution[0].median_hours) : null,
        byStatus: statusCounts,
        byCategory: Object.fromEntries(byCategory.map((r) => [r.category, r._count._all])),
        bySeverity: Object.fromEntries(bySeverity.map((r) => [r.severity, r._count._all])),
        byDepartment: [
          ...departments.map((d) => ({ id: d.id, name: d.name, open: Number(deptMap.get(d.id)?.open ?? 0), resolved: Number(deptMap.get(d.id)?.resolved ?? 0) })),
          ...(deptMap.has(null) ? [{ id: null, name: "Unassigned", open: Number(deptMap.get(null)!.open), resolved: Number(deptMap.get(null)!.resolved) }] : []),
        ],
        daily: daily.map((d) => ({ day: d.day.toISOString().slice(0, 10), created: Number(d.created), resolved: Number(d.resolved) })),
        days,
      });
    } catch (err) {
      next(err);
    }
  });
  return r;
}
