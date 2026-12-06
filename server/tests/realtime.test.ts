import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { attachRealtime } from "../src/realtime.js";
import type { MapPoint } from "../src/issues/map.js";

let http: HttpServer;
let rt: ReturnType<typeof attachRealtime>;
let client: Socket;

const point = (lat: number, lng: number, id = `i-${lat}-${lng}`): MapPoint => ({
  id,
  lat,
  lng,
  category: "POTHOLE",
  status: "SUBMITTED",
  severity: "HIGH",
  departmentId: null,
  createdAt: new Date().toISOString(),
});

function next<T>(event: string, timeoutMs = 1500): Promise<T | "timeout"> {
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      client.off(event, on);
      resolve("timeout");
    }, timeoutMs);
    const on = (p: T) => {
      clearTimeout(t);
      client.off(event, on);
      resolve(p);
    };
    client.on(event, on);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  http = createServer();
  rt = attachRealtime(http);
  await new Promise<void>((r) => http.listen(0, r));
  const { port } = http.address() as AddressInfo;
  client = connect(`http://localhost:${port}`, { transports: ["websocket"] });
  await new Promise<void>((r) => client.on("connect", () => r()));
});

afterAll(async () => {
  client.close();
  await rt.io.close();
});

describe("realtime viewport subscriptions", () => {
  it("rejects an invalid bbox", async () => {
    const err = next<{ error: string }>("map:error");
    client.emit("map:subscribe", { north: "x" });
    expect(await err).toEqual({ error: "invalid_bbox" });
  });

  it("delivers events inside the subscribed viewport only", async () => {
    await sleep(120);
    const sub = next<{ rooms: number }>("map:subscribed");
    client.emit("map:subscribe", { north: 13.1, south: 12.8, east: 77.8, west: 77.4 });
    expect(await sub).toMatchObject({ rooms: expect.any(Number) });

    const inside = next<{ issue: MapPoint }>("issue:created");
    rt.events.emitIssueCreated(point(12.97, 77.59, "inside"));
    expect(await inside).toMatchObject({ issue: { id: "inside" } });

    const outside = next<{ issue: MapPoint }>("issue:created", 400);
    rt.events.emitIssueCreated(point(28.61, 77.21, "delhi"));
    expect(await outside).toBe("timeout");
  });

  it("moves the subscription when the viewport changes", async () => {
    await sleep(120);
    const sub = next("map:subscribed");
    client.emit("map:subscribe", { north: 28.8, south: 28.4, east: 77.4, west: 77.0 });
    await sub;

    const delhi = next<{ issue: MapPoint; changed: string[] }>("issue:updated");
    rt.events.emitIssueUpdated({ ...point(28.61, 77.21, "delhi"), status: "RESOLVED" }, ["status"]);
    expect(await delhi).toMatchObject({ issue: { id: "delhi", status: "RESOLVED" }, changed: ["status"] });

    const blr = next("issue:created", 400);
    rt.events.emitIssueCreated(point(12.97, 77.59, "blr-after-move"));
    expect(await blr).toBe("timeout");
  });

  it("world-room subscribers get every event exactly once", async () => {
    await sleep(120);
    const sub = next("map:subscribed");
    client.emit("map:subscribe", { north: 80, south: -80, east: 179, west: -179 });
    await sub;

    let count = 0;
    const onCreated = () => count++;
    client.on("issue:created", onCreated);
    rt.events.emitIssueCreated(point(-33.86, 151.2, "sydney"));
    await sleep(300);
    client.off("issue:created", onCreated);
    expect(count).toBe(1);
  });
});
