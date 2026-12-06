/**
 * Complaint photos. POST /api/v1/uploads (signed in, multipart field "photo")
 * stores JPEG/PNG/WebP up to 5 MB under server/uploads/ with a random name and
 * returns { url: "/uploads/<name>" } to put in the report's photoUrl.
 * The file type is checked from its first bytes, not just the browser's label.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { requireAuth } from "./auth.js";

const MAX_BYTES = 5 * 1024 * 1024;

function sniff(buf: Buffer): "jpg" | "png" | "webp" | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

export function uploadsRouter(dir: string): { api: Router; files: express.Handler } {
  mkdirSync(dir, { recursive: true });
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
        await writeFile(join(dir, name), file.buffer, { flag: "wx" });
        res.status(201).json({ url: `/uploads/${name}` });
      } catch (e) {
        next(e);
      }
    });
  });

  const serveStatic = express.static(dir, {
    fallthrough: false,
    index: false,
    dotfiles: "deny",
    maxAge: "7d",
    immutable: true,
    setHeaders: (res) => res.setHeader("Content-Security-Policy", "default-src 'none'"),
  });
  // Missing files and blocked paths (e.g. "..") all answer a plain 404.
  const files: express.Handler = (req, res, next) =>
    serveStatic(req, res, (err?: unknown) => {
      if (res.headersSent) return next(err);
      res.status(404).json({ error: "not_found" });
    });
  return { api, files };
}
