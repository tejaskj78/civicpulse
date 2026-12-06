import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { optionalAuth, requireAuth, requireRole } from "../auth.js";
import { config } from "../config.js";
import type { Db } from "../db.js";
import { CATEGORY_DEPARTMENT } from "../departments.js";
import { IssueCategory, IssueSeverity, IssueStatus, Prisma } from "../generated/prisma/client.js";
import type { IssueEvents } from "../realtime.js";
import { mapQuerySchema, queryMap } from "./map.js";
import { previewSelect, toMapPoint } from "./public.js";

const createIssueSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(1).max(2000),
  category: z.enum(IssueCategory),
  severity: z.enum(IssueSeverity).optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: z.string().trim().min(1).max(300),
  // Either a photo uploaded through POST /uploads, or an external https URL.
  photoUrl: z
    .union([z.string().regex(/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/), z.url({ protocol: /^https$/ }).max(2048)])
    .optional(),
  departmentId: z.string().min(1).max(64).optional(),
});

const statusSchema = z.object({ status: z.enum(IssueStatus) });

const updateSchema = z
  .object({
    status: z.enum(IssueStatus).optional(),
    departmentId: z.string().min(1).max(64).nullable().optional(),
    severity: z.enum(IssueSeverity).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "nothing to update" });

const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(IssueStatus).optional(),
  category: z.enum(IssueCategory).optional(),
  departmentId: z.string().min(1).max(64).optional(),
  mine: z.enum(["1", "true"]).optional(),
  sort: z.enum(["newest", "oldest", "severity", "support"]).default("newest"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const SEVERITY_ORDER: Prisma.IssueOrderByWithRelationInput[] = [{ severity: "desc" }, { createdAt: "desc" }];

const idSchema = z.string().min(1).max(64);

export function issuesRouter(db: Db, events: IssueEvents): Router {
  const r = Router();

  const mapLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.map.rateLimitPerMinute,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "rate_limited" },
  });

  const createLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.createRateLimitPerMinute,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "rate_limited" },
  });

  r.get("/issues/map", mapLimiter, async (req, res, next) => {
    const parsed = mapQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_query", details: z.flattenError(parsed.error).fieldErrors });
      return;
    }
    try {
      const result = await queryMap(db, parsed.data);
      res.set("Cache-Control", "private, max-age=5");
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  r.get("/issues/:id/preview", async (req, res, next) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: "invalid_id" });
      return;
    }
    try {
      const issue = await db.issue.findUnique({ where: { id: id.data }, select: previewSelect });
      if (!issue) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.json({ issue });
    } catch (err) {
      next(err);
    }
  });

  r.post("/issues", createLimiter, requireAuth, async (req, res, next) => {
    const parsed = createIssueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body", details: z.flattenError(parsed.error).fieldErrors });
      return;
    }
    try {
      let departmentId = parsed.data.departmentId;
      if (!departmentId) {
        const dept = await db.department.findUnique({ where: { name: CATEGORY_DEPARTMENT[parsed.data.category] }, select: { id: true } });
        departmentId = dept?.id;
      }
      const issue = await db.issue.create({
        data: { ...parsed.data, departmentId, reporterId: req.user!.id },
        select: previewSelect,
      });
      events.emitIssueCreated(toMapPoint(issue));
      res.status(201).json({ issue });
    } catch (err) {
      next(err);
    }
  });

  const updateIssue = async (id: string, data: z.infer<typeof updateSchema>) => {
    const existing = await db.issue.findUnique({ where: { id }, select: { status: true, departmentId: true, severity: true } });
    if (!existing) return null;
    const patch: Prisma.IssueUncheckedUpdateInput = {};
    if (data.status && data.status !== existing.status) {
      patch.status = data.status;
      patch.resolvedAt = data.status === "RESOLVED" ? new Date() : null;
    }
    if (data.departmentId !== undefined && data.departmentId !== existing.departmentId) patch.departmentId = data.departmentId;
    if (data.severity && data.severity !== existing.severity) patch.severity = data.severity;
    const issue = await db.issue.update({ where: { id }, data: patch, select: previewSelect });
    const changed = Object.keys(patch).filter((k) => k !== "resolvedAt");
    if (changed.length) events.emitIssueUpdated(toMapPoint(issue), changed);
    return issue;
  };

  const officialUpdate =
    (schema: z.ZodType<z.infer<typeof updateSchema>>) =>
    async (req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) => {
      const id = idSchema.safeParse(req.params.id);
      const body = schema.safeParse(req.body);
      if (!id.success || !body.success) {
        res.status(400).json({ error: "invalid_request" });
        return;
      }
      try {
        if (body.data.departmentId) {
          const dept = await db.department.findUnique({ where: { id: body.data.departmentId }, select: { id: true } });
          if (!dept) {
            res.status(400).json({ error: "unknown_department" });
            return;
          }
        }
        const issue = await updateIssue(id.data, body.data);
        if (!issue) {
          res.status(404).json({ error: "not_found" });
          return;
        }
        res.json({ issue });
      } catch (err) {
        next(err);
      }
    };

  r.patch("/issues/:id", requireAuth, requireRole("OFFICIAL", "ADMIN"), officialUpdate(updateSchema));
  r.patch("/issues/:id/status", requireAuth, requireRole("OFFICIAL", "ADMIN"), officialUpdate(statusSchema));

  // Reports page: paginated, searchable list (public fields only).
  r.get("/issues", optionalAuth, async (req, res, next) => {
    const parsed = listSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_query", details: z.flattenError(parsed.error).fieldErrors });
      return;
    }
    const q = parsed.data;
    if (q.mine && !req.user) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    const where: Prisma.IssueWhereInput = {
      ...(q.status && { status: q.status }),
      ...(q.category && { category: q.category }),
      ...(q.departmentId && { departmentId: q.departmentId }),
      ...(q.mine && req.user && { reporterId: req.user.id }),
      ...(q.q && {
        OR: [
          { title: { contains: q.q, mode: "insensitive" as const } },
          { description: { contains: q.q, mode: "insensitive" as const } },
          { address: { contains: q.q, mode: "insensitive" as const } },
        ],
      }),
    };
    const orderBy: Prisma.IssueOrderByWithRelationInput[] =
      q.sort === "oldest" ? [{ createdAt: "asc" }] : q.sort === "severity" ? SEVERITY_ORDER : q.sort === "support" ? [{ supportCount: "desc" }, { createdAt: "desc" }] : [{ createdAt: "desc" }];
    try {
      const [total, issues] = await Promise.all([
        db.issue.count({ where }),
        db.issue.findMany({ where, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize, select: previewSelect }),
      ]);
      res.json({ total, page: q.page, pageSize: q.pageSize, issues });
    } catch (err) {
      next(err);
    }
  });

  r.get("/issues/:id", async (req, res, next) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: "invalid_id" });
      return;
    }
    try {
      const issue = await db.issue.findUnique({ where: { id: id.data }, select: { ...previewSelect, resolvedAt: true } });
      if (!issue) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.json({ issue });
    } catch (err) {
      next(err);
    }
  });

  r.get("/departments", async (_req, res, next) => {
    try {
      const departments = await db.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
      res.set("Cache-Control", "public, max-age=300");
      res.json({ departments });
    } catch (err) {
      next(err);
    }
  });

  return r;
}
