import "dotenv/config";
import { resolve } from "node:path";

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Env ${name} must be a number, got "${raw}"`);
  return n;
}

const nodeEnv = process.env.NODE_ENV ?? "development";

export const config = {
  nodeEnv,
  port: num("PORT", 4000),
  databaseUrl: process.env.DATABASE_URL ?? "",
  jwtSecret: process.env.JWT_SECRET ?? (nodeEnv === "production" ? "" : "dev-only-change-me"),
  /** Comma-separated list of allowed browser origins for CORS + Socket.IO. */
  corsOrigins: (process.env.CORS_ORIGINS ?? process.env.RENDER_EXTERNAL_URL ?? "http://localhost:5180").split(",").map((s) => s.trim()).filter(Boolean),
  /**
   * Emails that become ADMIN when they sign up (comma-separated). Set this on a
   * public deployment so a stranger can't claim admin by registering first.
   * When empty, the very first account becomes ADMIN (fine for a local install).
   */
  adminEmails: (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  /** Built website (client/dist). When it exists the API server also serves the site. */
  clientDist: resolve(process.env.CLIENT_DIST ?? "../client/dist"),
  /** Number of reverse proxies in front of the server (for client IPs in rate limits). */
  trustProxy: num("TRUST_PROXY", 1),
  /** Lets `POST /api/v1/dev/token` mint test JWTs. Never enabled in production. */
  allowDevTokens: nodeEnv !== "production" && process.env.ALLOW_DEV_TOKENS === "true",

  map: {
    /** Requests per minute per IP on the map endpoint. */
    rateLimitPerMinute: num("MAP_RATE_LIMIT_PER_MINUTE", 240),
    /** Above this many matching issues, the API switches to grid aggregation. */
    pointLimitHighZoom: num("MAP_POINT_LIMIT_HIGH_ZOOM", 3000),
    pointLimitMidZoom: num("MAP_POINT_LIMIT_MID_ZOOM", 1500),
    pointLimitLowZoom: num("MAP_POINT_LIMIT_LOW_ZOOM", 500),
    maxCells: num("MAP_MAX_CELLS", 2500),
  },
  createRateLimitPerMinute: num("CREATE_RATE_LIMIT_PER_MINUTE", 10),
  /** Where complaint photos are stored (served at /uploads). */
  uploadsDir: resolve(process.env.UPLOADS_DIR ?? "uploads"),
};

export function assertProductionConfig(): void {
  if (!config.databaseUrl) throw new Error("DATABASE_URL is required");
  if (!config.jwtSecret) throw new Error("JWT_SECRET is required in production");
}
