/**
 * Imperative marker manager. Owns every AdvancedMarkerElement on the map and
 * reconciles them against the latest data by id:
 *   - new issues → new markers
 *   - changed status/severity/category → content swapped in place
 *   - issues that left the loaded area → removed
 * React never renders markers, so thousands of reports stay cheap.
 */
import { MarkerClusterer, SuperClusterAlgorithm, type Cluster, type Marker } from "@googlemaps/markerclusterer";
import type { DisplayMode, MapCell, MapPoint, Status } from "../../types";
import type { LayerStats } from "../engine";
import { createClusterElement, createIssueMarkerElement, issueAriaLabel, markerVisualKey } from "../markerContent";

type AME = google.maps.marker.AdvancedMarkerElement;

interface Entry {
  marker: AME;
  point: MapPoint;
  visualKey: string;
}

export interface LayerHandlers {
  onSelect(id: string): void;
}

export class IssueMarkerLayer {
  private readonly markers = new Map<string, Entry>();
  private readonly pointOf = new WeakMap<object, MapPoint>();
  private readonly cells = new Map<string, { marker: AME; cell: MapCell }>();
  private readonly clusterer: MarkerClusterer;
  private mode: DisplayMode = "clusters";
  private selectedId: string | null = null;
  readonly stats: LayerStats = { markers: 0, cells: 0, lastDiffMs: 0, added: 0, removed: 0, updated: 0 };

  constructor(
    private readonly map: google.maps.Map,
    private readonly Marker: typeof google.maps.marker.AdvancedMarkerElement,
    private readonly handlers: LayerHandlers,
  ) {
    this.clusterer = new MarkerClusterer({
      map,
      markers: [],
      algorithm: new SuperClusterAlgorithm({ radius: 72, maxZoom: 17 }),
      renderer: { render: (cluster) => this.renderCluster(cluster) },
      onClusterClick: (_e, cluster, m) => {
        if (cluster.bounds) m.fitBounds(cluster.bounds, 64);
      },
    });
  }

  private renderCluster(cluster: Cluster): Marker {
    const statuses: Status[] = [];
    for (const m of cluster.markers ?? []) {
      const p = this.pointOf.get(m);
      if (p) statuses.push(p.status);
    }
    const count = cluster.count;
    return new this.Marker({
      position: cluster.position,
      content: createClusterElement(count, { statuses }),
      title: `${count} reports here. Zoom in.`,
      zIndex: 1_000_000 + count,
      gmpClickable: true,
    });
  }

  private makeMarker(p: MapPoint): AME {
    const marker = new this.Marker({
      position: { lat: p.lat, lng: p.lng },
      content: createIssueMarkerElement(p),
      title: issueAriaLabel(p),
      gmpClickable: true,
      zIndex: this.zIndexFor(p),
    });
    marker.addEventListener("gmp-click", () => this.handlers.onSelect(p.id));
    this.pointOf.set(marker, p);
    return marker;
  }

  private zIndexFor(p: MapPoint): number {
    const sev = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 }[p.severity];
    return p.id === this.selectedId ? 999_999 : 100 + sev;
  }

  /** Reconcile markers with `points`. */
  setPoints(points: MapPoint[]): void {
    const t0 = performance.now();
    const seen = new Set<string>();
    const added: AME[] = [];
    const removed: AME[] = [];
    let updated = 0;

    for (const p of points) {
      seen.add(p.id);
      const existing = this.markers.get(p.id);
      if (!existing) {
        const marker = this.makeMarker(p);
        this.markers.set(p.id, { marker, point: p, visualKey: markerVisualKey(p) });
        added.push(marker);
        continue;
      }
      const vk = markerVisualKey(p);
      if (vk !== existing.visualKey) {
        const content = createIssueMarkerElement(p);
        if (p.id === this.selectedId) content.classList.add("is-selected");
        existing.marker.content = content;
        existing.marker.title = issueAriaLabel(p);
        existing.visualKey = vk;
        updated++;
      }
      if (existing.point.lat !== p.lat || existing.point.lng !== p.lng) {
        existing.marker.position = { lat: p.lat, lng: p.lng };
        updated++;
      }
      existing.point = p;
      this.pointOf.set(existing.marker, p);
    }

    for (const [id, e] of this.markers) {
      if (seen.has(id)) continue;
      e.marker.map = null;
      removed.push(e.marker);
      this.markers.delete(id);
    }

    if (this.mode === "markers") {
      for (const m of added) m.map = this.map;
    } else if (this.mode === "clusters") {
      if (removed.length) this.clusterer.removeMarkers(removed, true);
      if (added.length) this.clusterer.addMarkers(added, true);
      if (added.length || removed.length || updated) this.clusterer.render();
    }

    Object.assign(this.stats, {
      markers: this.markers.size,
      lastDiffMs: Math.round((performance.now() - t0) * 10) / 10,
      added: added.length,
      removed: removed.length,
      updated,
    });
  }

  /** Server-side aggregated cells (shown when the area has too many reports). */
  setCells(cells: MapCell[]): void {
    const seen = new Set<string>();
    for (const c of cells) {
      seen.add(c.key);
      const existing = this.cells.get(c.key);
      if (existing && existing.cell.count === c.count && existing.cell.critical === c.critical) continue;
      if (existing) existing.marker.map = null;
      const marker = new this.Marker({
        position: { lat: c.lat, lng: c.lng },
        content: createClusterElement(c.count, { critical: c.critical }),
        title: `${c.count} reports in this area. Zoom in.`,
        gmpClickable: true,
        zIndex: 1_000_000 + c.count,
        map: this.mode === "heatmap" ? null : this.map,
      });
      marker.addEventListener("gmp-click", () => {
        this.map.panTo({ lat: c.lat, lng: c.lng });
        this.map.setZoom((this.map.getZoom() ?? 10) + 2);
      });
      this.cells.set(c.key, { marker, cell: c });
    }
    for (const [key, e] of this.cells) {
      if (seen.has(key)) continue;
      e.marker.map = null;
      this.cells.delete(key);
    }
    this.stats.cells = this.cells.size;
  }

  setMode(mode: DisplayMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    const all = [...this.markers.values()].map((e) => e.marker);
    // Clear *and redraw* so already-rendered cluster bubbles are removed.
    this.clusterer.clearMarkers();
    if (mode === "markers") {
      for (const m of all) m.map = this.map;
    } else if (mode === "clusters") {
      for (const m of all) m.map = null;
      this.clusterer.addMarkers(all);
    } else {
      for (const m of all) m.map = null;
    }
    for (const { marker } of this.cells.values()) marker.map = mode === "heatmap" ? null : this.map;
  }

  setSelected(id: string | null): void {
    const prev = this.selectedId ? this.markers.get(this.selectedId) : undefined;
    this.selectedId = id;
    if (prev) {
      (prev.marker.content as HTMLElement | null)?.classList.remove("is-selected");
      prev.marker.zIndex = this.zIndexFor(prev.point);
    }
    const next = id ? this.markers.get(id) : undefined;
    if (next) {
      (next.marker.content as HTMLElement | null)?.classList.add("is-selected");
      next.marker.zIndex = this.zIndexFor(next.point);
    }
  }

  getPoint(id: string): MapPoint | undefined {
    return this.markers.get(id)?.point;
  }

  destroy(): void {
    this.clusterer.clearMarkers(true);
    this.clusterer.setMap(null);
    for (const { marker } of this.markers.values()) marker.map = null;
    for (const { marker } of this.cells.values()) marker.map = null;
    this.markers.clear();
    this.cells.clear();
  }
}
