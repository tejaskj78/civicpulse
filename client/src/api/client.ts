import { config, readAuthToken } from "../config";
import { filtersToParams } from "../lib/filters";
import type { AnalyticsSummary, BBox, Category, Department, Filters, IssueDetail, IssueList, IssuePreview, MapResponse, Role, Severity, Status, User } from "../types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: "Wrong email or password.",
  email_taken: "An account with this email already exists. Try signing in.",
  rate_limited: "Too many attempts. Please wait a minute and try again.",
  file_too_large: "That photo is larger than 5 MB.",
  unsupported_type: "Please choose a JPG, PNG or WebP photo.",
  unauthorized: "Please sign in again.",
  forbidden: "Your account isn't allowed to do that.",
  cannot_demote_self: "You can't remove your own admin role.",
};

/** Authenticated JSON request. */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json");
  if (init.body && !(init.body instanceof FormData)) headers.set("content-type", "application/json");
  const token = readAuthToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(`${config.apiUrl}${path}`, { ...init, headers });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "Couldn't reach the CivicPulse server.");
  }
  if (!res.ok) {
    let code: string | undefined;
    try {
      code = ((await res.json()) as { error?: string }).error;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, (code && MESSAGES[code]) || `Request failed (${res.status})`, code);
  }
  return (await res.json()) as T;
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${config.apiUrl}${path}`, { signal, headers: { accept: "application/json" } });
  if (!res.ok) {
    const msg = res.status === 429 ? "Too many requests – slow down a little." : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as T;
}

const round = (n: number) => String(Math.round(n * 1e5) / 1e5);

export function mapUrl(bbox: BBox, zoom: number, filters: Filters): string {
  const params = new URLSearchParams({
    north: round(bbox.north),
    south: round(bbox.south),
    east: round(bbox.east),
    west: round(bbox.west),
    zoom: String(Math.floor(zoom)),
    ...filtersToParams(filters),
  });
  return `/api/v1/issues/map?${params}`;
}

export function fetchMap(bbox: BBox, zoom: number, filters: Filters, signal: AbortSignal): Promise<MapResponse> {
  return getJson<MapResponse>(mapUrl(bbox, zoom, filters), signal);
}

const previewCache = new Map<string, IssuePreview>();

export async function fetchPreview(id: string, signal: AbortSignal, fresh = false): Promise<IssuePreview> {
  if (!fresh) {
    const hit = previewCache.get(id);
    if (hit) return hit;
  }
  const { issue } = await getJson<{ issue: IssuePreview }>(`/api/v1/issues/${encodeURIComponent(id)}/preview`, signal);
  previewCache.set(id, issue);
  if (previewCache.size > 200) previewCache.delete(previewCache.keys().next().value!);
  return issue;
}

export function invalidatePreview(id: string): void {
  previewCache.delete(id);
}

export async function fetchDepartments(signal: AbortSignal): Promise<Department[]> {
  const { departments } = await getJson<{ departments: Department[] }>("/api/v1/departments", signal);
  return departments;
}

// ---- accounts ----------------------------------------------------------------
export interface AuthResult {
  token: string;
  user: User;
}
export const register = (name: string, email: string, password: string) =>
  apiRequest<AuthResult>("/api/v1/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) });
export const login = (email: string, password: string) =>
  apiRequest<AuthResult>("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
export const fetchMe = () => apiRequest<AuthResult>("/api/v1/auth/me");
export const fetchUsers = () => apiRequest<{ users: (User & { reports: number })[] }>("/api/v1/users");
export const setUserRole = (id: string, role: Role) =>
  apiRequest<{ user: User }>(`/api/v1/users/${encodeURIComponent(id)}/role`, { method: "PATCH", body: JSON.stringify({ role }) });

// ---- reports -----------------------------------------------------------------
export interface NewIssue {
  title: string;
  description: string;
  category: Category;
  severity: Severity;
  latitude: number;
  longitude: number;
  address: string;
  photoUrl?: string;
}
export const createIssue = (body: NewIssue) => apiRequest<{ issue: IssuePreview }>("/api/v1/issues", { method: "POST", body: JSON.stringify(body) });

export async function uploadPhoto(file: File): Promise<string> {
  const form = new FormData();
  form.append("photo", file);
  return (await apiRequest<{ url: string }>("/api/v1/uploads", { method: "POST", body: form })).url;
}

export interface ListQuery {
  q?: string;
  status?: Status | "";
  category?: Category | "";
  mine?: boolean;
  sort?: "newest" | "oldest" | "severity" | "support";
  page?: number;
  pageSize?: number;
}
export function listIssues(query: ListQuery, signal?: AbortSignal): Promise<IssueList> {
  const p = new URLSearchParams();
  if (query.q) p.set("q", query.q);
  if (query.status) p.set("status", query.status);
  if (query.category) p.set("category", query.category);
  if (query.mine) p.set("mine", "1");
  if (query.sort) p.set("sort", query.sort);
  p.set("page", String(query.page ?? 1));
  p.set("pageSize", String(query.pageSize ?? 25));
  return apiRequest<IssueList>(`/api/v1/issues?${p}`, { signal });
}
export const fetchIssue = (id: string, signal?: AbortSignal) =>
  apiRequest<{ issue: IssueDetail }>(`/api/v1/issues/${encodeURIComponent(id)}`, { signal });
export const updateIssue = (id: string, patch: { status?: Status; departmentId?: string | null; severity?: Severity }) =>
  apiRequest<{ issue: IssuePreview }>(`/api/v1/issues/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });

export const fetchAnalytics = (days: number, signal?: AbortSignal) =>
  apiRequest<AnalyticsSummary>(`/api/v1/analytics/summary?days=${days}`, { signal });

// ---- address lookup (free, OpenStreetMap via Photon) ---------------------------
export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&lang=en&limit=1`, { signal });
    if (!res.ok) return null;
    const f = ((await res.json()) as { features: { properties: Record<string, string | undefined> }[] }).features[0];
    if (!f) return null;
    const p = f.properties;
    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    return [p.name !== p.street ? p.name : undefined, street || undefined, p.district ?? p.locality, p.city, p.state].filter(Boolean).join(", ") || null;
  } catch {
    return null;
  }
}
