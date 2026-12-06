/**
 * Complaint photos. POST /api/v1/uploads (signed in, multipart field "photo")
 * stores a JPEG/PNG/WebP of up to 5 MB and returns { url: "/uploads/<name>" }
 * to put in the report's photoUrl. The file type is checked from its first
 * bytes, not just the browser's label.
 *
 * Photos are kept in the database (table "Photo"), so they survive restarts on
 * hosts with a wiped disk. Photos saved to server/uploads/ by older versions
 * are still served from there.
 */
import { randomBytes } from "node:crypto";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { requireAuth } from "./auth.js";
import type { Db } from "./db.js";

const MAX_BYTES = 5 * 1024 * 1024;
const NAME = /^([a-f0-9]{32})\.(jpg|png|webp)$/;
const MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

function sniff(buf: Buffer): "jpg" | "png" | "webp" | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

export function uploadsRouter(db: Db, legacyDir: string): { api: Router; files: express.Handler } {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });
  const limiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "rate_limited" } });
  const api = Router();

  api.post("/uploads", limiter, requireAuth, (req, res, next) => {
    upload.single("photo")(req, res, async (err: unknown) => {
      if (err) {
        const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
        res.status(tooBig ? 413 : 400).json({ error: tooBig ? "file_too_large" : "invalid_upload" });
        return;
      }
      const file = req.file;
      const ext = file ? sniff(file.buffer) : null;
      if (!file || !ext) {
        res.status(400).json({ error: "unsupported_type" });
        return;
      }
      try {
        const name = `${randomBytes(16).toString("hex")}.${ext}`;
        await db.photo.create({ data: { name, mime: MIME[ext], data: new Uint8Array(file.buffer) } });
        res.status(201).json({ url: `/uploads/${name}` });
      } catch (e) {
        next(e);
      }
    });
  });

  const legacy = express.static(legacyDir, {
    fallthrough: false,
    index: false,
    dotfiles: "deny",
    maxAge: "7d",
    immutable: true,
    setHeaders: (res) => res.setHeader("Content-Security-Policy", "default-src 'none'"),
  });
  const notFound = (res: express.Response) => res.status(404).json({ error: "not_found" });

  // Anything that isn't a well-formed photo name (e.g. "..") is a plain 404.
  const files: express.Handler = async (req, res, next) => {
    const name = req.path.replace(/^\//, "");
    if (req.method !== "GET" && req.method !== "HEAD") return notFound(res);
    if (!NAME.test(name)) return notFound(res);
    try {
      const photo = await db.photo.findUnique({ where: { name } });
      if (photo) {
        res.setHeader("Content-Type", photo.mime);
        res.setHeader("Cache-Control", "public, max-age=604800, immutable");
        res.setHeader("Content-Security-Policy", "default-src 'none'");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.end(Buffer.from(photo.data));
        return;
      }
    } catch (e) {
      return next(e);
    }
    legacy(req, res, () => {
      if (!res.headersSent) notFound(res);
    });
  };
  return { api, files };
}
