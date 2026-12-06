/**
 * One Socket.IO connection for the whole app (module singleton), with
 * listeners attached once and routed through a ref – so re-renders never
 * stack duplicate handlers.
 */
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { config, readAuthToken } from "../config";
import type { BBox, MapPoint } from "../types";

interface ServerToClient {
  "issue:created": (p: { issue: MapPoint }) => void;
  "issue:updated": (p: { issue: MapPoint; changed: string[] }) => void;
}
interface ClientToServer {
  "map:subscribe": (bbox: BBox) => void;
}

let socket: Socket<ServerToClient, ClientToServer> | null = null;
let users = 0;

function getSocket(): Socket<ServerToClient, ClientToServer> {
  if (!socket) {
    socket = io(config.apiUrl || undefined, {
      path: "/socket.io",
      transports: ["websocket", "polling"],
      auth: (cb) => cb({ token: readAuthToken() ?? undefined }),
      reconnectionDelayMax: 10_000,
    });
  }
  return socket;
}

export interface RealtimeHandlers {
  onCreated(issue: MapPoint): void;
  onUpdated(issue: MapPoint, changed: string[]): void;
  /** Called after a reconnect: events may have been missed, so refetch. */
  onResync(): void;
}

export type RealtimeStatus = "connecting" | "live" | "offline";

export function useRealtime(handlers: RealtimeHandlers, bbox: BBox | null): RealtimeStatus {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const bboxRef = useRef(bbox);
  bboxRef.current = bbox;
  const [status, setStatus] = useState<RealtimeStatus>("connecting");

  useEffect(() => {
    const s = getSocket();
    users++;
    let hasConnected = s.connected;
    setStatus(s.connected ? "live" : "connecting");

    const onConnect = () => {
      setStatus("live");
      if (bboxRef.current) s.emit("map:subscribe", bboxRef.current);
      if (hasConnected) handlersRef.current.onResync();
      hasConnected = true;
    };
    const onDisconnect = () => setStatus("offline");
    const onCreated = ({ issue }: { issue: MapPoint }) => handlersRef.current.onCreated(issue);
    const onUpdated = ({ issue, changed }: { issue: MapPoint; changed: string[] }) => handlersRef.current.onUpdated(issue, changed);

    s.on("connect", onConnect);
    s.on("disconnect", onDisconnect);
    s.on("connect_error", onDisconnect);
    s.on("issue:created", onCreated);
    s.on("issue:updated", onUpdated);

    return () => {
      s.off("connect", onConnect);
      s.off("disconnect", onDisconnect);
      s.off("connect_error", onDisconnect);
      s.off("issue:created", onCreated);
      s.off("issue:updated", onUpdated);
      users--;
      if (users === 0) {
        s.disconnect();
        socket = null;
      }
    };
  }, []);

  // Re-subscribe whenever the loaded area changes.
  const key = bbox ? `${bbox.north},${bbox.south},${bbox.east},${bbox.west}` : "";
  useEffect(() => {
    const s = socket;
    if (s?.connected && bboxRef.current) s.emit("map:subscribe", bboxRef.current);
  }, [key]);

  return status;
}
