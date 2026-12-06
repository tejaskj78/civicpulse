/**
 * Leaflet implementation of IssueLayer: same marker/cluster visuals as the
 * Google version (shared DOM builders in ../markerContent), diffed by id.
 */
import * as L from "leaflet";
import { HeatLayer } from "leaflet.heat";
import { MarkerClusterGroup } from "leaflet.markercluster";
import type { DisplayMode, MapCell, MapPoint, Status } from "../../types";
import type { IssueLayer, LayerStats } from "../engine";
import { clusterSize, createClusterElement, createIssueMarkerElement, issueAriaLabel, markerVisualKey } from "../markerContent";

type IssueMarker = L.Marker & { cpPoint?: MapPoint };

interface Entry {
  marker: IssueMarker;
  el: HTMLElement;
  point: MapPoint;
  visualKey: string;
}

/**
 * The plugins ship Leaflet-2-style typings; at runtime their layers are normal
 * Leaflet 1.9 layers (peer range ^1.9.0), so bridge the types in one place.
 */
const asLayer = (layer: object): L.Layer => layer as unknown as L.Layer;

const SEVERITY_Z = { LOW: 0, MEDIUM: 100, HIGH: 200, CRITICAL: 300 } as const;

function pinIcon(el: HTMLElement): L.DivIcon {
  return L.divIcon({ html: el, className: "cp-leaflet-icon", iconSize: [36, 44], iconAnchor: [18, 44] });
}

function clusterIcon(count: number, opts: { statuses?: Status[]; critical?: number }): L.DivIcon {
  const s = clusterSize(count);
  return L.divIcon({ html: createClusterElement(count, opts), className: "cp-leaflet-icon cp-leaflet-cluster", iconSize: [s, s], iconAnchor: [s / 2, s / 2] });
}

export class LeafletIssueLayer implements IssueLayer {
  private readonly entries = new Map<string, Entry>();
  private readonly cellMarkers = new Map<string, { marker: L.Marker; cell: MapCell }>();
  private readonly clusters: MarkerClusterGroup;
  private readonly pins = L.layerGroup();
  private readonly cellGroup = L.layerGroup();
  private heat: HeatLayer | null = null;
  private mode: DisplayMode = "clusters";
  private selectedId: string | null = null;
  private points: MapPoint[] = [];
  private cells: MapCell[] = [];
  readonly stats: LayerStats = { markers: 0, cells: 0, lastDiffMs: 0, added: 0, removed: 0, updated: 0 };

  constructor(
    private readonly map: L.Map,
    private readonly handlers: { onSelect(id: string): void; onError(err: unknown): void },
  ) {
    this.clusters = new MarkerClusterGroup({
      maxClusterRadius: 64,
      chunkedLoading: true,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      iconCreateFunction: (cluster) => {
        const statuses: Status[] = [];
        for (const m of cluster.getAllChildMarkers() as IssueMarker[]) if (m.cpPoint) statuses.push(m.cpPoint.status);
        return clusterIcon(cluster.getChildCount(), { statuses });
      },
    });
    this.map.addLayer(asLayer(this.clusters));
    this.map.addLayer(this.cellGroup);
  }

  private container(): L.LayerGroup | MarkerClusterGroup | null {
    if (this.mode === "clusters") return this.clusters;
    if (this.mode === "markers") return this.pins;
    return null;
  }

  private makeMarker(p: MapPoint): Entry {
    const el = createIssueMarkerElement(p);
    const label = issueAriaLabel(p);
    const marker: IssueMarker = L.marker([p.lat, p.lng], {
      icon: pinIcon(el),
      title: label,
      alt: label,
      keyboard: true,
      riseOnHover: true,
      zIndexOffset: SEVERITY_Z[p.severity],
    });
    marker.cpPoint = p;
    marker.on("click", () => this.handlers.onSelect(p.id));
    return { marker, el, point: p, visualKey: markerVisualKey(p) };
  }

  setPoints(points: MapPoint[]): void {
    const t0 = performance.now();
    this.points = points;
    const seen = new Set<string>();
    const added: IssueMarker[] = [];
    const removed: IssueMarker[] = [];
    const restyled: IssueMarker[] = [];

    for (const p of points) {
      seen.add(p.id);
      const e = this.entries.get(p.id);
      if (!e) {
        const entry = this.makeMarker(p);
        this.entries.set(p.id, entry);
        added.push(entry.marker);
        continue;
      }
      const vk = markerVisualKey(p);
      if (vk !== e.visualKey) {
        e.el = createIssueMarkerElement(p);
        if (p.id === this.selectedId) e.el.classList.add("is-selected");
        e.marker.setIcon(pinIcon(e.el));
        e.marker.setZIndexOffset(p.id === this.selectedId ? 10_000 : SEVERITY_Z[p.severity]);
        e.visualKey = vk;
        restyled.push(e.marker);
      }
      if (e.point.lat !== p.lat || e.point.lng !== p.lng) e.marker.setLatLng([p.lat, p.lng]);
      e.point = p;
      e.marker.cpPoint = p;
    }
    for (const [id, e] of this.entries) {
      if (seen.has(id)) continue;
      removed.push(e.marker);
      this.entries.delete(id);
    }

    if (this.mode === "clusters") {
      if (removed.length) this.clusters.removeLayers(removed);
      if (added.length) this.clusters.addLayers(added);
      if (restyled.length) this.clusters.refreshClusters(restyled);
    } else if (this.mode === "markers") {
      for (const m of removed) this.pins.removeLayer(m);
      for (const m of added) this.pins.addLayer(m);
    }
    this.renderHeat();

    Object.assign(this.stats, {
      markers: this.entries.size,
      lastDiffMs: Math.round((performance.now() - t0) * 10) / 10,
      added: added.length,
      removed: removed.length,
      updated: restyled.length,
    });
  }

  setCells(cells: MapCell[]): void {
    this.cells = cells;
    const seen = new Set<string>();
    for (const c of cells) {
      seen.add(c.key);
      const existing = this.cellMarkers.get(c.key);
      if (existing && existing.cell.count === c.count && existing.cell.critical === c.critical) continue;
      if (existing) this.cellGroup.removeLayer(existing.marker);
      const marker = L.marker([c.lat, c.lng], {
        icon: clusterIcon(c.count, { critical: c.critical }),
        title: `${c.count} reports in this area. Zoom in.`,
        keyboard: true,
        zIndexOffset: 1000,
      });
      marker.on("click", () => this.map.setView([c.lat, c.lng], this.map.getZoom() + 2));
      this.cellMarkers.set(c.key, { marker, cell: c });
      this.cellGroup.addLayer(marker);
    }
    for (const [key, e] of this.cellMarkers) {
      if (seen.has(key)) continue;
      this.cellGroup.removeLayer(e.marker);
      this.cellMarkers.delete(key);
    }
    this.stats.cells = this.cellMarkers.size;
    this.renderHeat();
  }

  setMode(mode: DisplayMode): void {
    if (mode === this.mode) return;
    const all = [...this.entries.values()].map((e) => e.marker);
    const from = this.container();
    if (from === this.clusters) this.clusters.clearLayers();
    else if (from === this.pins) this.pins.clearLayers();
    if (from) this.map.removeLayer(asLayer(from));
    this.mode = mode;
    const to = this.container();
    if (to === this.clusters) this.clusters.addLayers(all);
    else if (to === this.pins) for (const m of all) this.pins.addLayer(m);
    if (to) this.map.addLayer(asLayer(to));
    if (mode === "heatmap") this.map.removeLayer(this.cellGroup);
    else this.map.addLayer(this.cellGroup);
    this.renderHeat();
  }

  /** Density from real data: 1 per report, or the server's count per cell. */
  private renderHeat(): void {
    if (this.mode !== "heatmap") {
      if (this.heat) {
        this.map.removeLayer(asLayer(this.heat));
        this.heat = null;
      }
      return;
    }
    try {
      const data: [number, number, number][] = this.points.length
        ? this.points.map((p) => [p.lat, p.lng, 1])
        : this.cells.map((c) => [c.lat, c.lng, c.count]);
      const maxWeight = data.reduce((m, d) => Math.max(m, d[2]), 1);
      // Points reach full weight from zoom 13 (the plugin fades by zoom below its
      // maxZoom, which otherwise defaults to the map's 19 and washes everything out).
      const max = this.points.length ? 3 : Math.max(1, maxWeight * 0.5);
      if (!this.heat) {
        this.heat = new HeatLayer(data, {
          radius: 26,
          blur: 20,
          minOpacity: 0.25,
          maxZoom: 13,
          max,
          gradient: { 0.2: "#2563eb", 0.4: "#0ea5e9", 0.6: "#22c55e", 0.75: "#eab308", 0.9: "#f97316", 1: "#ef4444" },
        });
        this.map.addLayer(asLayer(this.heat));
      } else {
        this.heat.setOptions({ max });
        this.heat.setLatLngs(data);
      }
    } catch (err) {
      this.handlers.onError(err);
    }
  }

  setSelected(id: string | null): void {
    const prev = this.selectedId ? this.entries.get(this.selectedId) : undefined;
    this.selectedId = id;
    if (prev) {
      prev.el.classList.remove("is-selected");
      prev.marker.setZIndexOffset(SEVERITY_Z[prev.point.severity]);
    }
    const next = id ? this.entries.get(id) : undefined;
    if (next) {
      next.el.classList.add("is-selected");
      next.marker.setZIndexOffset(10_000);
    }
  }

  destroy(): void {
    for (const layer of [this.clusters, this.pins, this.cellGroup, this.heat]) if (layer) this.map.removeLayer(asLayer(layer));
    this.entries.clear();
    this.cellMarkers.clear();
  }
}
