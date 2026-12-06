import type { IssueCategory } from "./generated/prisma/client.js";

/** Departments every CivicPulse install starts with (configuration, not demo data). */
export const DEFAULT_DEPARTMENTS = [
  "Roads & Infrastructure",
  "Solid Waste Management",
  "Water Supply & Sewerage",
  "Electrical & Streetlights",
  "Storm Water Drains",
  "Traffic Engineering",
] as const;

/** New reports are routed to a department by category; officials can change it. */
export const CATEGORY_DEPARTMENT: Record<IssueCategory, (typeof DEFAULT_DEPARTMENTS)[number]> = {
  POTHOLE: "Roads & Infrastructure",
  PUBLIC_INFRASTRUCTURE: "Roads & Infrastructure",
  OTHER: "Roads & Infrastructure",
  GARBAGE: "Solid Waste Management",
  WATER_LEAKAGE: "Water Supply & Sewerage",
  STREETLIGHT: "Electrical & Streetlights",
  DRAINAGE: "Storm Water Drains",
  TRAFFIC_SIGNAL: "Traffic Engineering",
};
