import type { Category, Severity, Status } from "../types";

export const STATUS_META: Record<Status, { label: string; color: string }> = {
  SUBMITTED: { label: "Submitted", color: "#3b82f6" },
  UNDER_REVIEW: { label: "Under review", color: "#8b5cf6" },
  ASSIGNED: { label: "Assigned", color: "#f97316" },
  IN_PROGRESS: { label: "In progress", color: "#eab308" },
  RESOLVED: { label: "Resolved", color: "#22c55e" },
  REJECTED: { label: "Rejected", color: "#6b7280" },
};

export const SEVERITY_META: Record<Severity, { label: string; rank: number }> = {
  LOW: { label: "Low", rank: 0 },
  MEDIUM: { label: "Medium", rank: 1 },
  HIGH: { label: "High", rank: 2 },
  CRITICAL: { label: "Critical", rank: 3 },
};

/** 24×24 stroke icons (stroke = currentColor). Original simple glyphs. */
const ICONS: Record<Category, string> = {
  POTHOLE:
    '<path d="M3 17h18"/><ellipse cx="12" cy="12.5" rx="6" ry="2.5"/><path d="M9 12.5l1.5-1 1.5 1.2 1.5-1 1.5.8"/>',
  GARBAGE:
    '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
  WATER_LEAKAGE: '<path d="M12 3.5c3.5 4.4 5.5 7.6 5.5 10.2a5.5 5.5 0 0 1-11 0c0-2.6 2-5.8 5.5-10.2z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5"/>',
  STREETLIGHT:
    '<path d="M8 21h8"/><path d="M12 21V8"/><path d="M12 8c0-2.5 1.7-4 4.5-4H19"/><path d="M17 4l2.5 3.5h-5"/>',
  DRAINAGE: '<circle cx="12" cy="12" r="8"/><path d="M8 8.5v7M12 6v12M16 8.5v7"/>',
  TRAFFIC_SIGNAL:
    '<rect x="8" y="2.5" width="8" height="17" rx="2.5"/><circle cx="12" cy="6.5" r="1.4"/><circle cx="12" cy="11" r="1.4"/><circle cx="12" cy="15.5" r="1.4"/><path d="M12 19.5V22"/>',
  PUBLIC_INFRASTRUCTURE: '<path d="M3 20h18"/><path d="M4 10l8-5.5 8 5.5"/><path d="M6 10v8M10 10v8M14 10v8M18 10v8"/>',
  OTHER: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/>',
};

export const CATEGORY_LABEL: Record<Category, string> = {
  POTHOLE: "Pothole",
  GARBAGE: "Garbage",
  WATER_LEAKAGE: "Water leakage",
  STREETLIGHT: "Streetlight",
  DRAINAGE: "Drainage",
  TRAFFIC_SIGNAL: "Traffic signal",
  PUBLIC_INFRASTRUCTURE: "Public infrastructure",
  OTHER: "Other",
};

export function categoryIconSvg(category: Category, size = 16): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[category]}</svg>`;
}
