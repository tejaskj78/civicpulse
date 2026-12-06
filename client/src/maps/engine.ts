/**
 * What the app needs from a map, independent of the provider.
 * Two implementations:
 *   - google/googleEngine.ts  Google Maps JS API (needs an API key + Map ID)
 *   - osm/osmEngine.ts        Leaflet + OpenStreetMap (free, no key)
 * useMapEngine picks one: Google when a key is configured and loads, otherwise OSM.
 */
import type { BBox, DisplayMode, MapCell, MapPoint } from "../types";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Camera {
  center: LatLng;
  zoom: number;
}

export interface LayerStats {
  markers: number;
  cells: number;
  lastDiffMs: number;
  added: number;
  removed: number;
  updated: number;
}

/** Owns every issue marker / cluster / heatmap on the map. Never React-rendered. */
export interface IssueLayer {
  readonly stats: LayerStats;
  setPoints(points: MapPoint[]): void;
  setCells(cells: MapCell[]): void;
  setMode(mode: DisplayMode): void;
  setSelected(id: string | null): void;
  destroy(): void;
}

export interface PlaceSuggestion {
  id: string;
  main: string;
  secondary: string;
  /** Provider-specific payload used by `go`. */
  ref: unknown;
}

export interface PlaceSearch {
  /** Shown under the suggestion list, as each provider requires. */
  readonly attribution: string;
  suggest(query: string, signal: AbortSignal): Promise<PlaceSuggestion[]>;
  /** Move the map to the place; resolves to the name to show in the box. */
  go(s: PlaceSuggestion): Promise<string>;
  /** Call when a search session ends without a selection. */
  reset(): void;
}

export interface MapEngine {
  readonly kind: "google" | "osm";
  /** Visible bounds + zoom, or null before the map has a size. */
  getView(): { bbox: BBox; zoom: number } | null;
  getCamera(): Camera | null;
  /** Fires after every pan/zoom settles. Returns an unsubscribe function. */
  onIdle(cb: () => void): () => void;
  panTo(p: LatLng, minZoom?: number): void;
  setView(center: LatLng, zoom: number): void;
  zoomBy(delta: number): void;
  setMapType(type: "roadmap" | "hybrid"): void;
  showMyLocation(p: LatLng): void;
  createIssueLayer(handlers: { onSelect(id: string): void; onError(err: unknown): void }): IssueLayer;
  readonly search: PlaceSearch;
  destroy(): void;
}
