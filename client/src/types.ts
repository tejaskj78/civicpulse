// Mirrors server/src/issues/map.ts and public.ts. Keep in sync.

export const CATEGORIES = [
  "POTHOLE",
  "GARBAGE",
  "WATER_LEAKAGE",
  "STREETLIGHT",
  "DRAINAGE",
  "TRAFFIC_SIGNAL",
  "PUBLIC_INFRASTRUCTURE",
  "OTHER",
] as const;
export const STATUSES = ["SUBMITTED", "UNDER_REVIEW", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "REJECTED"] as const;
export const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export type Category = (typeof CATEGORIES)[number];
export type Status = (typeof STATUSES)[number];
export type Severity = (typeof SEVERITIES)[number];

export interface BBox {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  category: Category;
  status: Status;
  severity: Severity;
  departmentId: string | null;
  createdAt: string;
}

export interface MapCell {
  key: string;
  lat: number;
  lng: number;
  count: number;
  critical: number;
}

export interface MapResponse {
  mode: "points" | "aggregate";
  total: number;
  statusCounts: Partial<Record<Status, number>>;
  points: MapPoint[];
  cells: MapCell[];
  cellSizeDeg: number | null;
  limit: number;
  bbox: BBox;
  tookMs: number;
}

export interface IssuePreview {
  id: string;
  title: string;
  description: string;
  category: Category;
  status: Status;
  severity: Severity;
  latitude: number;
  longitude: number;
  address: string;
  photoUrl: string | null;
  supportCount: number;
  createdAt: string;
  updatedAt: string;
  department: { id: string; name: string } | null;
}

export interface Department {
  id: string;
  name: string;
}

export type DatePreset = "all" | "24h" | "7d" | "30d" | "90d";

export interface Filters {
  categories: Category[];
  statuses: Status[];
  severities: Severity[];
  departmentId: string | null;
  date: DatePreset;
}

export type DisplayMode = "markers" | "clusters" | "heatmap";

export type Role = "CITIZEN" | "OFFICIAL" | "ADMIN";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface IssueDetail extends IssuePreview {
  resolvedAt?: string | null;
}

export interface IssueList {
  total: number;
  page: number;
  pageSize: number;
  issues: IssuePreview[];
}

export interface AnalyticsSummary {
  total: number;
  open: number;
  resolved: number;
  resolutionRate: number | null;
  medianResolutionHours: number | null;
  byStatus: Partial<Record<Status, number>>;
  byCategory: Partial<Record<Category, number>>;
  bySeverity: Partial<Record<Severity, number>>;
  byDepartment: { id: string | null; name: string; open: number; resolved: number }[];
  daily: { day: string; created: number; resolved: number }[];
  days: number;
}
