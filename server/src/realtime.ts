/**
 * Socket.IO realtime layer.
 *
 * Clients send `map:subscribe` with their viewport; the server puts the socket
 * into "tile rooms" (zoom-8 web-mercator tiles) covering it. New or changed
 * issues are emitted only to the room of the tile they fall in (plus the world
 * room for very zoomed-out viewers). This scales horizontally with the
 * Socket.IO Redis adapter because it relies only on rooms.
 *
 * Payloads are public `MapPoint`s – never reporter data.
 */
import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { z } from "zod";
import { verifyToken, type AuthUser } from "./auth.js";
import { config } from "./config.js";
import { WORLD_ROOM, roomsForBBox, tileRoom } from "./geo.js";
import type { MapPoint } from "./issues/map.js";

export interface IssueEvents {
  emitIssueCreated(point: MapPoint): void;
  emitIssueUpdated(point: MapPoint, changed: string[]): void;
}

export interface ServerToClient {
  "issue:created": (p: { issue: MapPoint }) => void;
  "issue:updated": (p: { issue: MapPoint; changed: string[] }) => void;
  "map:subscribed": (p: { rooms: number }) => void;
  "map:error": (p: { error: string }) => void;
}

export interface ClientToServer {
  "map:subscribe": (bbox: unknown) => void;
}

interface SocketData {
  user: AuthUser | null;
  lastSubscribeAt: number;
}

const bboxSchema = z
  .object({
    north: z.number().min(-90).max(90),
    south: z.number().min(-90).max(90),
    east: z.number().min(-360).max(360),
    west: z.number().min(-360).max(360),
  })
  .refine((b) => b.south <= b.north);

const SUBSCRIBE_MIN_INTERVAL_MS = 100;

export function attachRealtime(http: HttpServer): { io: Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>; events: IssueEvents } {
  const io = new Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>(http, {
    cors: { origin: config.corsOrigins, credentials: true },
    path: "/socket.io",
  });

  io.use((socket, next) => {
    // Auth is optional: the public map is viewable anonymously, but we attach
    // the user when a valid token is supplied (for future private channels).
    const token = typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : "";
    socket.data.user = token ? verifyToken(token) : null;
    socket.data.lastSubscribeAt = 0;
    next();
  });

  io.on("connection", (socket) => {
    socket.on("map:subscribe", (raw) => {
      const now = Date.now();
      if (now - socket.data.lastSubscribeAt < SUBSCRIBE_MIN_INTERVAL_MS) return;
      socket.data.lastSubscribeAt = now;

      const parsed = bboxSchema.safeParse(raw);
      if (!parsed.success) {
        socket.emit("map:error", { error: "invalid_bbox" });
        return;
      }
      const wanted = new Set(roomsForBBox(parsed.data));
      for (const room of socket.rooms) {
        if (room.startsWith("geo:") && !wanted.has(room)) void socket.leave(room);
      }
      for (const room of wanted) void socket.join(room);
      socket.emit("map:subscribed", { rooms: wanted.size });
    });
  });

  const events: IssueEvents = {
    emitIssueCreated(issue) {
      io.to([tileRoom(issue.lat, issue.lng), WORLD_ROOM]).emit("issue:created", { issue });
    },
    emitIssueUpdated(issue, changed) {
      io.to([tileRoom(issue.lat, issue.lng), WORLD_ROOM]).emit("issue:updated", { issue, changed });
    },
  };

  return { io, events };
}

export const noopEvents: IssueEvents = {
  emitIssueCreated() {},
  emitIssueUpdated() {},
};
