import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Uploads go to a temp dir for this test file.
const uploadsDir = mkdtempSync(join(tmpdir(), "cp-uploads-"));
process.env.UPLOADS_DIR = uploadsDir;

const { createApp } = await import("../src/app.js");
const { createPrisma } = await import("../src/db.js");
const { verifyPassword } = await import("../src/auth.js");

const db = createPrisma(process.env.DATABASE_URL!);
const updates: { id: string; status: string; changed: string[] }[] = [];
const app = createApp(db, {
  emitIssueCreated: () => {},
  emitIssueUpdated: (p, changed) => updates.push({ id: p.id, status: p.status, changed }),
});

const PNG_1x1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

let adminToken = "";
let citizenToken = "";
let citizenId = "";
let officialToken = "";

beforeAll(async () => {
  // Start from no admin so "first account becomes admin" is testable even after other test files.
  await db.issue.deleteMany({});
  await db.user.deleteMany({});
  await db.photo.deleteMany({});
  for (const name of ["Roads & Infrastructure", "Water Supply & Sewerage", "Solid Waste Management"]) {
    await db.department.upsert({ where: { name }, update: {}, create: { name } });
  }
});
afterAll(async () => {
  // Leave the shared test database as other test files expect it.
  await db.issue.deleteMany({});
  await db.user.deleteMany({});
  await db.department.deleteMany({ where: { name: { in: ["Roads & Infrastructure", "Water Supply & Sewerage", "Solid Waste Management"] } } });
  await db.$disconnect();
});

describe("accounts", () => {
  it("makes the first account an admin and later ones citizens", async () => {
    const a = await request(app).post("/api/v1/auth/register").send({ name: "Tejas", email: "Admin@Example.com", password: "correct horse" });
    expect(a.status).toBe(201);
    expect(a.body.user).toMatchObject({ role: "ADMIN", email: "admin@example.com" });
    expect(a.body.user).not.toHaveProperty("passwordHash");
    adminToken = a.body.token;

    const c = await request(app).post("/api/v1/auth/register").send({ name: "Citizen", email: "citizen@example.com", password: "password123" });
    expect(c.body.user.role).toBe("CITIZEN");
    citizenToken = c.body.token;
    citizenId = c.body.user.id;
  });

  it("stores passwords hashed", async () => {
    const u = await db.user.findUnique({ where: { email: "citizen@example.com" } });
    expect(u!.passwordHash).toMatch(/^scrypt\$/);
    expect(u!.passwordHash).not.toContain("password123");
    expect(await verifyPassword("password123", u!.passwordHash)).toBe(true);
    expect(await verifyPassword("password124", u!.passwordHash)).toBe(false);
  });

  it("rejects duplicate emails, short passwords and bad logins", async () => {
    expect((await request(app).post("/api/v1/auth/register").send({ name: "X", email: "citizen@example.com", password: "password123" })).status).toBe(400); // name too short
    expect((await request(app).post("/api/v1/auth/register").send({ name: "Dup", email: "CITIZEN@example.com", password: "password123" })).status).toBe(409);
    expect((await request(app).post("/api/v1/auth/register").send({ name: "Short", email: "s@example.com", password: "short" })).status).toBe(400);
    const wrong = await request(app).post("/api/v1/auth/login").send({ email: "citizen@example.com", password: "nope-nope" });
    const unknown = await request(app).post("/api/v1/auth/login").send({ email: "ghost@example.com", password: "nope-nope" });
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it("logs in and returns the current user", async () => {
    const login = await request(app).post("/api/v1/auth/login").send({ email: "CITIZEN@example.com", password: "password123" });
    expect(login.status).toBe(200);
    const me = await request(app).get("/api/v1/auth/me").set("authorization", `Bearer ${login.body.token}`);
    expect(me.body.user.email).toBe("citizen@example.com");
    expect((await request(app).get("/api/v1/auth/me")).status).toBe(401);
  });

  it("lets only admins list users and change roles", async () => {
    expect((await request(app).get("/api/v1/users").set("authorization", `Bearer ${citizenToken}`)).status).toBe(403);
    const list = await request(app).get("/api/v1/users").set("authorization", `Bearer ${adminToken}`);
    expect(list.body.users.map((u: { email: string }) => u.email)).toEqual(["admin@example.com", "citizen@example.com"]);

    const o = await request(app).post("/api/v1/auth/register").send({ name: "Officer", email: "officer@example.com", password: "password123" });
    const promote = await request(app).patch(`/api/v1/users/${o.body.user.id}/role`).set("authorization", `Bearer ${adminToken}`).send({ role: "OFFICIAL" });
    expect(promote.body.user.role).toBe("OFFICIAL");
    // /auth/me hands back a token carrying the new role
    const me = await request(app).get("/api/v1/auth/me").set("authorization", `Bearer ${o.body.token}`);
    officialToken = me.body.token;
    expect(me.body.user.role).toBe("OFFICIAL");

    const admin = list.body.users[0];
    expect((await request(app).patch(`/api/v1/users/${admin.id}/role`).set("authorization", `Bearer ${adminToken}`).send({ role: "CITIZEN" })).body.error).toBe("cannot_demote_self");
  });
});

describe("reporting a complaint", () => {
  let photoUrl = "";
  let issueId = "";

  it("uploads a photo (signed in, real image bytes only)", async () => {
    expect((await request(app).post("/api/v1/uploads").attach("photo", PNG_1x1, "a.png")).status).toBe(401);
    const fake = await request(app).post("/api/v1/uploads").set("authorization", `Bearer ${citizenToken}`).attach("photo", Buffer.from("<script>alert(1)</script>"), { filename: "x.png", contentType: "image/png" });
    expect(fake.body.error).toBe("unsupported_type");
    const ok = await request(app).post("/api/v1/uploads").set("authorization", `Bearer ${citizenToken}`).attach("photo", PNG_1x1, "pothole.png");
    expect(ok.status).toBe(201);
    expect(ok.body.url).toMatch(/^\/uploads\/[a-f0-9]{32}\.png$/);
    photoUrl = ok.body.url;
    expect(await db.photo.count()).toBe(1);
    const served = await request(app).get(photoUrl);
    expect(served.status).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect((await request(app).get("/uploads/../package.json")).status).toBe(404);
  });

  it("creates a report routed to the category's department", async () => {
    const res = await request(app)
      .post("/api/v1/issues")
      .set("authorization", `Bearer ${citizenToken}`)
      .send({ title: "Burst pipe", description: "Water everywhere", category: "WATER_LEAKAGE", severity: "HIGH", latitude: 12.97, longitude: 77.59, address: "MG Road", photoUrl });
    expect(res.status).toBe(201);
    expect(res.body.issue.department.name).toBe("Water Supply & Sewerage");
    expect(res.body.issue.photoUrl).toBe(photoUrl);
    issueId = res.body.issue.id;
    const bad = await request(app).post("/api/v1/issues").set("authorization", `Bearer ${citizenToken}`).send({ title: "x photo", description: "d", category: "OTHER", latitude: 1, longitude: 1, address: "a", photoUrl: "/uploads/../../etc/passwd" });
    expect(bad.status).toBe(400);
  });

  it("lists, searches and filters reports, including my own", async () => {
    await request(app).post("/api/v1/issues").set("authorization", `Bearer ${adminToken}`).send({ title: "Garbage pile", description: "Smells", category: "GARBAGE", latitude: 12.95, longitude: 77.6, address: "Indiranagar" });
    const all = await request(app).get("/api/v1/issues");
    expect(all.body.total).toBe(2);
    expect(JSON.stringify(all.body)).not.toContain("reporter");
    expect((await request(app).get("/api/v1/issues?q=indira")).body.issues.map((i: { title: string }) => i.title)).toEqual(["Garbage pile"]);
    expect((await request(app).get("/api/v1/issues?category=WATER_LEAKAGE")).body.total).toBe(1);
    expect((await request(app).get("/api/v1/issues?mine=1")).status).toBe(401);
    const mine = await request(app).get("/api/v1/issues?mine=1").set("authorization", `Bearer ${citizenToken}`);
    expect(mine.body.issues.map((i: { title: string }) => i.title)).toEqual(["Burst pipe"]);
    const page2 = await request(app).get("/api/v1/issues?pageSize=1&page=2");
    expect(page2.body.issues).toHaveLength(1);
  });

  it("lets officials (not citizens) update status and department, tracking resolution time", async () => {
    expect((await request(app).patch(`/api/v1/issues/${issueId}`).set("authorization", `Bearer ${citizenToken}`).send({ status: "RESOLVED" })).status).toBe(403);
    const roads = await db.department.findUnique({ where: { name: "Roads & Infrastructure" } });
    updates.length = 0;
    const res = await request(app).patch(`/api/v1/issues/${issueId}`).set("authorization", `Bearer ${officialToken}`).send({ status: "IN_PROGRESS", departmentId: roads!.id });
    expect(res.body.issue).toMatchObject({ status: "IN_PROGRESS", department: { name: "Roads & Infrastructure" } });
    expect(updates).toEqual([{ id: issueId, status: "IN_PROGRESS", changed: ["status", "departmentId"] }]);

    await request(app).patch(`/api/v1/issues/${issueId}`).set("authorization", `Bearer ${officialToken}`).send({ status: "RESOLVED" });
    const detail = await request(app).get(`/api/v1/issues/${issueId}`);
    expect(detail.body.issue.status).toBe("RESOLVED");
    expect(detail.body.issue.resolvedAt).toBeTruthy();
    expect((await request(app).patch(`/api/v1/issues/${issueId}`).set("authorization", `Bearer ${officialToken}`).send({ departmentId: "nope" })).body.error).toBe("unknown_department");
  });
});

describe("analytics", () => {
  it("summarises real counts only", async () => {
    const res = await request(app).get("/api/v1/analytics/summary?days=7");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 2, open: 1, resolved: 1, resolutionRate: 0.5, byCategory: { WATER_LEAKAGE: 1, GARBAGE: 1 } });
    expect(res.body.daily).toHaveLength(7);
    expect(res.body.daily.reduce((s: number, d: { created: number }) => s + d.created, 0)).toBe(2);
    expect(res.body.daily.reduce((s: number, d: { resolved: number }) => s + d.resolved, 0)).toBe(1);
    expect(res.body.medianResolutionHours).toBeGreaterThanOrEqual(0);
    const roads = res.body.byDepartment.find((d: { name: string }) => d.name === "Roads & Infrastructure");
    expect(roads).toMatchObject({ open: 0, resolved: 1 });
    expect(JSON.stringify(res.body)).not.toContain("Burst pipe");
  });
});
