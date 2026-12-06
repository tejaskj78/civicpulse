import compression from "compression";
import cors from "cors";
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
  app.set("trust proxy", 1); // correct client IPs for rate limiting behind one proxy
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(compression());
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: "32kb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  const uploads = uploadsRouter(config.uploadsDir);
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
