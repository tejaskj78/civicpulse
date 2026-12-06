import { describe, expect, it } from "vitest";
import { clusterSize, createClusterElement, createIssueMarkerElement, formatCount, issueAriaLabel, statusRing } from "../src/maps/markerContent";
import type { MapPoint } from "../src/types";

const p: MapPoint = { id: "1", lat: 1, lng: 1, category: "WATER_LEAKAGE", status: "IN_PROGRESS", severity: "CRITICAL", departmentId: null, createdAt: "" };

describe("marker content", () => {
  it("encodes status, severity and category", () => {
    const el = createIssueMarkerElement(p);
    expect(el.dataset.status).toBe("IN_PROGRESS");
    expect(el.dataset.severity).toBe("CRITICAL");
    expect(el.style.getPropertyValue("--cp-status")).toBe("#eab308");
    expect(el.querySelector(".cp-marker__sev")?.textContent).toBe("!!");
    expect(el.querySelector("svg")).not.toBeNull();
  });
  it("omits the severity badge for low severity", () => {
    expect(createIssueMarkerElement({ ...p, severity: "LOW" }).querySelector(".cp-marker__sev")).toBeNull();
  });
  it("builds accessible labels", () => {
    expect(issueAriaLabel(p)).toBe("Water leakage issue, In progress, Critical severity");
  });
  it("sizes and formats clusters", () => {
    expect(clusterSize(1)).toBe(34);
    expect(clusterSize(1_000_000)).toBe(72);
    expect(formatCount(950)).toBe("950");
    expect(formatCount(1500)).toBe("1.5k");
    expect(formatCount(25_400)).toBe("25k");
    const el = createClusterElement(1200, { critical: 3 });
    expect(el.textContent).toContain("1.2k");
    expect(el.querySelector(".cp-cluster__crit")?.textContent).toBe("3");
  });
  it("draws a status ring proportional to the mix", () => {
    expect(statusRing(["RESOLVED", "RESOLVED", "SUBMITTED", "SUBMITTED"])).toBe("conic-gradient(#22c55e 0.0deg 180.0deg, #3b82f6 180.0deg 360.0deg)");
  });
});
