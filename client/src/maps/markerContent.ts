/**
 * Plain-DOM builders for marker and cluster content. Markers are NOT React
 * components: thousands of them would be too costly to reconcile.
 */
import type { MapPoint, Status } from "../types";
import { CATEGORY_LABEL, SEVERITY_META, STATUS_META, categoryIconSvg } from "./markerStyles";

export function issueAriaLabel(p: MapPoint): string {
  return `${CATEGORY_LABEL[p.category]} issue, ${STATUS_META[p.status].label}, ${SEVERITY_META[p.severity].label} severity`;
}

/** Fingerprint of everything that affects how a marker looks. */
export function markerVisualKey(p: MapPoint): string {
  return `${p.category}|${p.status}|${p.severity}`;
}

export function createIssueMarkerElement(p: MapPoint): HTMLElement {
  const el = document.createElement("div");
  el.className = "cp-marker";
  el.dataset.id = p.id;
  el.dataset.status = p.status;
  el.dataset.severity = p.severity;
  el.style.setProperty("--cp-status", STATUS_META[p.status].color);
  const sev = p.severity === "HIGH" || p.severity === "CRITICAL" ? `<span class="cp-marker__sev" aria-hidden="true">${p.severity === "CRITICAL" ? "!!" : "!"}</span>` : "";
  el.innerHTML = `<span class="cp-marker__pin">${categoryIconSvg(p.category, 16)}</span>${sev}<span class="cp-marker__tip" aria-hidden="true"></span>`;
  return el;
}

/** Size grows with log(count) so 10 vs 10,000 is distinguishable but bounded. */
export function clusterSize(count: number): number {
  return Math.round(Math.min(72, 34 + Math.log10(Math.max(1, count)) * 12));
}

export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/** Conic-gradient ring showing the status mix inside a cluster. */
export function statusRing(statuses: Status[]): string {
  if (!statuses.length) return "var(--cp-accent)";
  const counts = new Map<Status, number>();
  for (const s of statuses) counts.set(s, (counts.get(s) ?? 0) + 1);
  let acc = 0;
  const stops: string[] = [];
  for (const [s, n] of counts) {
    const from = (acc / statuses.length) * 360;
    acc += n;
    const to = (acc / statuses.length) * 360;
    stops.push(`${STATUS_META[s].color} ${from.toFixed(1)}deg ${to.toFixed(1)}deg`);
  }
  return `conic-gradient(${stops.join(", ")})`;
}

export function createClusterElement(count: number, opts: { statuses?: Status[]; critical?: number } = {}): HTMLElement {
  const el = document.createElement("div");
  el.className = "cp-cluster";
  const size = clusterSize(count);
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.setProperty("--cp-ring", opts.statuses ? statusRing(opts.statuses) : "var(--cp-accent)");
  const crit = opts.critical ? `<span class="cp-cluster__crit" title="${opts.critical} critical">${formatCount(opts.critical)}</span>` : "";
  el.innerHTML = `<span class="cp-cluster__count">${formatCount(count)}</span>${crit}`;
  return el;
}
