import compression from "compression";
import cors from "cors";
import { existsSync } from "node:fs";
import { join } from "node:path";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { z } from "zod";
import { signToken } from "./auth.js";
import { config } from "./config.js";
import type { Db } from "./db.js";
import { UserRole } from "./generated/prisma/client.js";
import { analyticsRouter } from "./analytics.js";
import { issuesRouter } from "./issues/routes.js";
import { uploadsRouter } from "./uploads.js";
import { usersRouter } from "./users/routes.js";
import type { IssueEvents } from "./realtime.js";

export function createApp(db: Db, events: IssueEvents): express.Express {
  const app = express();
  app.set("trust proxy", config.trustProxy); // correct client IPs for rate limiting behind a proxy
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // The map pulls tiles, satellite imagery and search results from other
          // sites (OpenStreetMap, Esri, Photon, or Google when configured).
          "script-src": ["'self'", "https://maps.googleapis.com", "https://maps.gstatic.com"],
          "img-src": ["'self'", "data:", "blob:", "https:"],
          "connect-src": ["'self'", "https:", "wss:"],
          "worker-src": ["'self'", "blob:"],
          "font-src": ["'self'", "https:", "data:"],
        },
      },
      // OpenStreetMap's tile servers refuse requests that don't say which site they come from.
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    }),
  );
  app.use(compression());
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: "32kb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  const uploads = uploadsRouter(db, config.uploadsDir);
  app.use("/uploads", uploads.files);
  app.use("/api/v1", issuesRouter(db, events));
  app.use("/api/v1", usersRouter(db));
  app.use("/api/v1", analyticsRouter(db));
  app.use("/api/v1", uploads.api);

  if (config.allowDevTokens) {
    // Development helper: mint a JWT for a seeded user so you can try the
    // create / status endpoints. Disabled unless ALLOW_DEV_TOKENS=true and
    // NODE_ENV !== production.
    const devBody = z.object({ email: z.email() });
    app.post("/api/v1/dev/token", async (req, res) => {
      const parsed = devBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid_body" });
        return;
      }
      const user = await db.user.findUnique({ where: { email: parsed.data.email } });
      if (!user) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.json({ token: signToken({ id: user.id, role: user.role }), role: user.role, roles: Object.values(UserRole) });
    });
  }

  // The website itself, when it has been built (production / hosted install).
  // In development Vite serves it instead and proxies /api here.
  const indexHtml = join(config.clientDist, "index.html");
  if (existsSync(indexHtml)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api\/|socket\.io\/|uploads\/).*/, (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(indexHtml);
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: "not_found" });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: "internal_error" });
  };
  app.use(onError);

  return app;
}
