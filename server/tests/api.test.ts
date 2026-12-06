import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { signToken } from "../src/auth.js";
import { createPrisma } from "../src/db.js";
import type { MapPoint, MapResponse } from "../src/issues/map.js";
import type { IssueEvents } from "../src/realtime.js";

const db = createPrisma(process.env.DATABASE_URL!);
const emitted: { type: "created" | "updated"; point: MapPoint; changed?: string[] }[] = [];
const events: IssueEvents = {
  emitIssueCreated: (point) => emitted.push({ type: "created", point }),
  emitIssueUpdated: (point, changed) => emitted.push({ type: "updated", point, changed }),
};
const app = createApp(db, events);

let citizenToken = "";
let officialToken = "";
let roadsDeptId = "";
let waterDeptId = "";

// Bengaluru-ish viewport
const BLR = { north: 13.1, south: 12.8, east: 77.8, west: 77.4, zoom: 14 };
const qs = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();

beforeAll(async () => {
  const citizen = await db.user.create({ data: { email: "c@test.dev", name: "C", role: "CITIZEN" } });
  const official = await db.user.create({ data: { email: "o@test.dev", name: "O", role: "OFFICIAL" } });
  citizenToken = signToken({ id: citizen.id, role: citizen.role });
  officialToken = signToken({ id: official.id, role: official.role });
  roadsDeptId = (await db.department.create({ data: { name: "Roads" } })).id;
  waterDeptId = (await db.department.create({ data: { name: "Water" } })).id;

  const base = { description: "d", address: "a", reporterId: citizen.id };
  await db.issue.createMany({
    data: [
      { ...base, title: "pothole blr", category: "POTHOLE", status: "SUBMITTED", severity: "HIGH", latitude: 12.97, longitude: 77.59, departmentId: roadsDeptId, createdAt: new Date("2026-11-01") },
      { ...base, title: "leak blr", category: "WATER_LEAKAGE", status: "RESOLVED", severity: "LOW", latitude: 12.93, longitude: 77.62, departmentId: waterDeptId, createdAt: new Date("2026-12-01") },
      { ...base, title: "garbage blr", category: "GARBAGE", status: "IN_PROGRESS", severity: "CRITICAL", latitude: 13.0, longitude: 77.56, createdAt: new Date("2026-12-03") },
      { ...base, title: "delhi", category: "POTHOLE", status: "SUBMITTED", severity: "MEDIUM", latitude: 28.61, longitude: 77.21 },
      { ...base, title: "fiji east", category: "OTHER", status: "SUBMITTED", severity: "LOW", latitude: -17.0, longitude: 179.5 },
      { ...base, title: "fiji west", category: "OTHER", status: "SUBMITTED", severity: "LOW", latitude: -17.1, longitude: -179.5 },
      { ...base, title: "null island", category: "OTHER", status: "SUBMITTED", severity: "LOW", latitude: -17.0, longitude: 0 },
    ],
  });
  // Dense cluster in Mysuru to exercise aggregation (limit is 50 in tests).
  await db.issue.createMany({
    data: Array.from({ length: 120 }, (_, i) => ({
      ...base,
      title: `dense ${i}`,
      category: "GARBAGE" as const,
      severity: i % 10 === 0 ? ("CRITICAL" as const) : ("LOW" as const),
      latitude: 12.3 + (i % 12) * 0.001,
      longitude: 76.6 + Math.floor(i / 12) * 0.001,
    })),
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("GET /api/v1/issues/map – validation", () => {
  it("rejects missing bounds", async () => {
    const res = await request(app).get("/api/v1/issues/map?zoom=10");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_query");
  });
  it("rejects south > north", async () => {
    const res = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, south: 14 })}`);
    expect(res.status).toBe(400);
  });
  it("rejects out-of-range latitude", async () => {
    const res = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, north: 95 })}`);
    expect(res.status).toBe(400);
  });
  it("rejects unknown category values", async () => {
    const res = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, category: "POTHOLE,DROP TABLE" })}`);
    expect(res.status).toBe(400);
  });
});

describe("GET /api/v1/issues/map – results", () => {
  it("returns only issues inside the viewport, with public fields only", async () => {
    const res = await request(app).get(`/api/v1/issues/map?${qs(BLR)}`);
    expect(res.status).toBe(200);
    const body = res.body as MapResponse;
    expect(body.mode).toBe("points");
    expect(body.total).toBe(3);
    expect(body.points.map((p) => p.lat).sort()).toEqual([12.93, 12.97, 13.0]);
    for (const p of body.points) {
      expect(Object.keys(p).sort()).toEqual(["category", "createdAt", "departmentId", "id", "lat", "lng", "severity", "status"]);
    }
    expect(JSON.stringify(body)).not.toContain("reporter");
    expect(body.statusCounts).toEqual({ SUBMITTED: 1, RESOLVED: 1, IN_PROGRESS: 1 });
  });

  it("applies category / status / severity filters", async () => {
    const cat = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, category: "pothole,garbage" })}`);
    expect(cat.body.total).toBe(2);
    const st = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, status: "RESOLVED" })}`);
    expect(st.body.points.map((p: MapPoint) => p.category)).toEqual(["WATER_LEAKAGE"]);
    const sev = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, severity: "CRITICAL,HIGH" })}`);
    expect(sev.body.total).toBe(2);
  });

  it("applies department and date filters", async () => {
    const dept = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, departmentId: roadsDeptId })}`);
    expect(dept.body.total).toBe(1);
    const since = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, since: "2026-11-15T00:00:00Z" })}`);
    expect(since.body.total).toBe(2);
  });

  it("handles viewports that cross the international date line", async () => {
    const res = await request(app).get(`/api/v1/issues/map?${qs({ north: -15, south: -20, west: 179, east: -179, zoom: 9 })}`);
    expect(res.status).toBe(200);
    const lngs = (res.body as MapResponse).points.map((p) => p.lng).sort((a, b) => a - b);
    expect(lngs).toEqual([-179.5, 179.5]);
  });

  it("accepts unnormalised longitudes (east > 180)", async () => {
    const res = await request(app).get(`/api/v1/issues/map?${qs({ north: -15, south: -20, west: 179, east: 181, zoom: 9 })}`);
    expect(res.body.total).toBe(2);
  });

  it("switches to grid aggregation when the viewport has too many issues", async () => {
    const res = await request(app).get(`/api/v1/issues/map?${qs({ north: 12.5, south: 12.2, east: 76.8, west: 76.5, zoom: 14 })}`);
    const body = res.body as MapResponse;
    expect(body.mode).toBe("aggregate");
    expect(body.points).toEqual([]);
    expect(body.total).toBe(120);
    expect(body.cells.reduce((s, c) => s + c.count, 0)).toBe(120);
    expect(body.cells.reduce((s, c) => s + c.critical, 0)).toBe(12);
    for (const c of body.cells) {
      expect(c.lat).toBeGreaterThan(12.2);
      expect(c.lng).toBeGreaterThan(76.5);
    }
  });

  it("caps results at low zoom using the low-zoom limit", async () => {
    const res = await request(app).get(`/api/v1/issues/map?${qs({ north: 85, south: -85, east: 180, west: -180, zoom: 2 })}`);
    expect(res.body.limit).toBe(500);
  });
});

describe("issue preview", () => {
  it("returns public preview fields with department, without reporter", async () => {
    const map = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, category: "POTHOLE" })}`);
    const id = map.body.points[0].id;
    const res = await request(app).get(`/api/v1/issues/${id}/preview`);
    expect(res.status).toBe(200);
    expect(res.body.issue.department.name).toBe("Roads");
    expect(res.body.issue.title).toBe("pothole blr");
    expect(res.body.issue).not.toHaveProperty("reporterId");
    expect(res.body.issue).not.toHaveProperty("reporter");
  });
  it("404s for unknown ids", async () => {
    expect((await request(app).get("/api/v1/issues/nope/preview")).status).toBe(404);
  });
});

describe("create + status update", () => {
  const body = { title: "New pothole", description: "Big one", category: "POTHOLE", latitude: 12.95, longitude: 77.6, address: "MG Road" };

  it("requires authentication to create", async () => {
    expect((await request(app).post("/api/v1/issues").send(body)).status).toBe(401);
  });

  it("validates the body", async () => {
    const res = await request(app).post("/api/v1/issues").set("authorization", `Bearer ${citizenToken}`).send({ ...body, latitude: 200 });
    expect(res.status).toBe(400);
  });

  it("creates, persists and emits a public event", async () => {
    emitted.length = 0;
    const res = await request(app).post("/api/v1/issues").set("authorization", `Bearer ${citizenToken}`).send(body);
    expect(res.status).toBe(201);
    expect(res.body.issue.status).toBe("SUBMITTED");
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.type).toBe("created");
    expect(emitted[0]!.point).toMatchObject({ lat: 12.95, lng: 77.6, category: "POTHOLE" });
    expect(JSON.stringify(emitted[0])).not.toContain("reporter");

    const map = await request(app).get(`/api/v1/issues/map?${qs(BLR)}`);
    expect(map.body.total).toBe(4);
  });

  it("only lets officials change status, and emits an update", async () => {
    const map = await request(app).get(`/api/v1/issues/map?${qs({ ...BLR, category: "POTHOLE", status: "SUBMITTED" })}`);
    const id = map.body.points[0].id;
    const asCitizen = await request(app).patch(`/api/v1/issues/${id}/status`).set("authorization", `Bearer ${citizenToken}`).send({ status: "RESOLVED" });
    expect(asCitizen.status).toBe(403);

    emitted.length = 0;
    const res = await request(app).patch(`/api/v1/issues/${id}/status`).set("authorization", `Bearer ${officialToken}`).send({ status: "RESOLVED" });
    expect(res.status).toBe(200);
    expect(res.body.issue.status).toBe("RESOLVED");
    expect(emitted).toEqual([{ type: "updated", point: expect.objectContaining({ id, status: "RESOLVED" }), changed: ["status"] }]);
  });

  it("lists departments", async () => {
    const res = await request(app).get("/api/v1/departments");
    expect(res.body.departments.map((d: { name: string }) => d.name)).toEqual(["Roads", "Water"]);
  });
});
