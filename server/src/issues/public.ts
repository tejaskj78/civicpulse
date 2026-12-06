/**
 * The ONLY shapes of issue data that leave the server on public channels
 * (map endpoint, preview endpoint, socket events). Reporter identity and
 * any other private fields are never selected here.
 */
import type { Issue } from "../generated/prisma/client.js";
import type { MapPoint } from "./map.js";

export const previewSelect = {
  id: true,
  title: true,
  description: true,
  category: true,
  status: true,
  severity: true,
  latitude: true,
  longitude: true,
  address: true,
  photoUrl: true,
  supportCount: true,
  createdAt: true,
  updatedAt: true,
  department: { select: { id: true, name: true } },
} as const;

export function toMapPoint(
  i: Pick<Issue, "id" | "latitude" | "longitude" | "category" | "status" | "severity" | "createdAt"> & { department: { id: string } | null },
): MapPoint {
  return {
    id: i.id,
    lat: i.latitude,
    lng: i.longitude,
    category: i.category,
    status: i.status,
    severity: i.severity,
    departmentId: i.department?.id ?? null,
    createdAt: i.createdAt.toISOString(),
  };
}
