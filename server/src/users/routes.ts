/**
 * Accounts.
 *  POST /auth/register  name, email, password → token. Emails listed in ADMIN_EMAILS
 *                       become ADMIN; with none listed, the very first account does
 *                       (bootstraps a local install). Everyone else is CITIZEN.
 *  POST /auth/login     email, password → token
 *  GET  /auth/me
 *  GET  /users          ADMIN: list accounts
 *  PATCH /users/:id/role ADMIN: make someone CITIZEN / OFFICIAL / ADMIN
 */
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { hashPassword, requireAuth, requireRole, signToken, verifyPassword } from "../auth.js";
import { config } from "../config.js";
import type { Db } from "../db.js";
import { UserRole } from "../generated/prisma/client.js";

const publicUser = { id: true, name: true, email: true, role: true, createdAt: true } as const;

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(8).max(200),
});
const loginSchema = z.object({
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(1).max(200),
});
const roleSchema = z.object({ role: z.enum(UserRole) });

export function usersRouter(db: Db): Router {
  const r = Router();
  const authLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "rate_limited" },
  });

  r.post("/auth/register", authLimiter, async (req, res, next) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body", details: z.flattenError(parsed.error).fieldErrors });
      return;
    }
    try {
      const { name, email, password } = parsed.data;
      if (await db.user.findUnique({ where: { email } })) {
        res.status(409).json({ error: "email_taken" });
        return;
      }
      const passwordHash = await hashPassword(password);
      const user = await db.$transaction(async (tx) => {
        let role: UserRole = "CITIZEN";
        if (config.adminEmails.length > 0) {
          if (config.adminEmails.includes(email)) role = "ADMIN";
        } else if ((await tx.user.count({ where: { role: "ADMIN" } })) === 0) {
          role = "ADMIN";
        }
        return tx.user.create({ data: { name, email, passwordHash, role }, select: publicUser });
      });
      res.status(201).json({ token: signToken({ id: user.id, role: user.role }), user });
    } catch (err) {
      next(err);
    }
  });

  r.post("/auth/login", authLimiter, async (req, res, next) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body" });
      return;
    }
    try {
      const user = await db.user.findUnique({ where: { email: parsed.data.email } });
      // Same answer for unknown email and wrong password.
      if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
        res.status(401).json({ error: "invalid_credentials" });
        return;
      }
      res.json({ token: signToken({ id: user.id, role: user.role }), user: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt } });
    } catch (err) {
      next(err);
    }
  });

  r.get("/auth/me", requireAuth, async (req, res, next) => {
    try {
      const user = await db.user.findUnique({ where: { id: req.user!.id }, select: publicUser });
      if (!user) {
        res.status(401).json({ error: "unauthorized" });
        return;
      }
      // Role may have changed since the token was issued: hand back a fresh token.
      res.json({ user, token: signToken({ id: user.id, role: user.role }) });
    } catch (err) {
      next(err);
    }
  });

  r.get("/users", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
    try {
      const users = await db.user.findMany({ select: { ...publicUser, _count: { select: { issues: true } } }, orderBy: { createdAt: "asc" } });
      res.json({ users: users.map(({ _count, ...u }) => ({ ...u, reports: _count.issues })) });
    } catch (err) {
      next(err);
    }
  });

  r.patch("/users/:id/role", requireAuth, requireRole("ADMIN"), async (req, res, next) => {
    const parsed = roleSchema.safeParse(req.body);
    const id = String(req.params.id ?? "");
    if (!parsed.success || !id) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    if (id === req.user!.id && parsed.data.role !== "ADMIN") {
      res.status(400).json({ error: "cannot_demote_self" });
      return;
    }
    try {
      const exists = await db.user.findUnique({ where: { id }, select: { id: true } });
      if (!exists) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      const user = await db.user.update({ where: { id }, data: { role: parsed.data.role }, select: publicUser });
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  return r;
}
