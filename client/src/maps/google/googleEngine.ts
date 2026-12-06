/** Google Maps implementation of MapEngine (vector map, Advanced Markers, Places API (New)). */
import { config } from "../../config";
import { normalizeLng } from "../../lib/geo";
import type { BBox, DisplayMode, MapCell, MapPoint } from "../../types";
import type { Camera, IssueLayer, LatLng, MapEngine, PlaceSearch, PlaceSuggestion } from "../engine";
import { HeatmapOverlay } from "./HeatmapOverlay";
import { IssueMarkerLayer } from "./IssueMarkerLayer";
import { loadMaps, loadPlaces, type MapsLibs } from "./loader";

function toBBox(bounds: google.maps.LatLngBounds): BBox {
  const ne = bounds.getNorthEast();
  const sw = bounds.getSouthWest();
  // When the whole world is visible horizontally, Maps reports an arbitrary west/east pair.
  if (bounds.toSpan().lng() >= 359.9) return { north: ne.lat(), south: sw.lat(), west: -180, east: 180 };
  return { north: ne.lat(), south: sw.lat(), east: normalizeLng(ne.lng()), west: normalizeLng(sw.lng()) };
}

/** Animate zoom with moveCamera so button zooms are as smooth as scroll zooms. */
function smoothZoom(map: google.maps.Map, delta: number, durationMs = 260): void {
  const from = map.getZoom() ?? 12;
  const to = Math.max(2, Math.min(21, Math.round(from) + delta));
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / durationMs);
    map.moveCamera({ zoom: from + (to - from) * (1 - (1 - t) ** 3) });
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Markers/clusters (IssueMarkerLayer) + deck.gl heatmap behind one IssueLayer. */
class GoogleIssueLayer implements IssueLayer {
  private readonly markers: IssueMarkerLayer;
  private readonly heat: HeatmapOverlay;
  private points: MapPoint[] = [];
  private cells: MapCell[] = [];

  constructor(map: google.maps.Map, libs: MapsLibs, handlers: { onSelect(id: string): void; onError(err: unknown): void }) {
    this.markers = new IssueMarkerLayer(map, libs.marker.AdvancedMarkerElement, { onSelect: handlers.onSelect });
    this.heat = new HeatmapOverlay(map, handlers.onError);
  }
  get stats() {
    return this.markers.stats;
  }
  setPoints(points: MapPoint[]) {
    this.points = points;
    this.markers.setPoints(points);
    this.heat.setData(this.points, this.cells);
  }
  setCells(cells: MapCell[]) {
    this.cells = cells;
    this.markers.setCells(cells);
    this.heat.setData(this.points, this.cells);
  }
  setMode(mode: DisplayMode) {
    this.markers.setMode(mode);
    void this.heat.setVisible(mode === "heatmap");
  }
  setSelected(id: string | null) {
    this.markers.setSelected(id);
  }
  destroy() {
    this.markers.destroy();
    this.heat.destroy();
  }
}

/**
 * Places API (New) autocomplete. One session token per search session keeps
 * billing to a single session per selected place.
 */
class GooglePlaceSearch implements PlaceSearch {
  readonly attribution = "Powered by Google";
  private token: google.maps.places.AutocompleteSessionToken | null = null;

  constructor(private readonly map: google.maps.Map) {}

  async suggest(query: string): Promise<PlaceSuggestion[]> {
    const places = await loadPlaces();
    this.token ??= new places.AutocompleteSessionToken();
    const request: google.maps.places.AutocompleteRequest = {
      input: query,
      sessionToken: this.token,
      locationBias: this.map.getBounds() ?? undefined,
    };
    if (config.regionCodes.length) request.includedRegionCodes = config.regionCodes;
    const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
    return suggestions
      .map((s) => s.placePrediction)
      .filter((p): p is google.maps.places.PlacePrediction => !!p)
      .slice(0, 6)
      .map((p) => ({ id: p.placeId, main: p.mainText?.text ?? p.text.text, secondary: p.secondaryText?.text ?? "", ref: p }));
  }

  async go(s: PlaceSuggestion): Promise<string> {
    const place = (s.ref as google.maps.places.PlacePrediction).toPlace();
    await place.fetchFields({ fields: ["location", "viewport", "displayName"] });
    this.token = null; // the session ends with fetchFields
    if (place.viewport) this.map.fitBounds(place.viewport);
    else if (place.location) {
      this.map.panTo(place.location);
      this.map.setZoom(16);
    }
    return place.displayName ?? s.main;
  }

  reset() {
    this.token = null;
  }
}

export async function createGoogleEngine(container: HTMLElement, camera: Camera): Promise<MapEngine> {
  const libs = await loadMaps();
  const map = new libs.maps.Map(container, {
    mapId: config.mapId,
    center: camera.center,
    zoom: camera.zoom,
    colorScheme: "DARK",
    disableDefaultUI: true,
    gestureHandling: "greedy",
    clickableIcons: false,
    isFractionalZoomEnabled: true,
    minZoom: 2,
    maxZoom: 21,
    backgroundColor: "#0b0f17",
  });
  let me: google.maps.marker.AdvancedMarkerElement | null = null;

  return {
    kind: "google",
    getView() {
      const bounds = map.getBounds();
      const zoom = map.getZoom();
      return bounds && zoom !== undefined ? { bbox: toBBox(bounds), zoom } : null;
    },
    getCamera() {
      const c = map.getCenter();
      const zoom = map.getZoom();
      return c && zoom !== undefined ? { center: { lat: c.lat(), lng: c.lng() }, zoom } : null;
    },
    onIdle(cb) {
      const l = map.addListener("idle", cb);
      return () => l.remove();
    },
    panTo(p: LatLng, minZoom?: number) {
      map.panTo(p);
      if (minZoom !== undefined && (map.getZoom() ?? 0) < minZoom) map.setZoom(minZoom);
    },
    setView(center, zoom) {
      map.panTo(center);
      map.setZoom(zoom);
    },
    zoomBy(delta) {
      smoothZoom(map, delta);
    },
    setMapType(type) {
      map.setMapTypeId(type);
    },
    showMyLocation(p) {
      if (!me) {
        const el = document.createElement("div");
        el.className = "cp-me";
        me = new libs.marker.AdvancedMarkerElement({ content: el, title: "Your location", zIndex: 2_000_000 });
      }
      me.position = p;
      me.map = map;
    },
    createIssueLayer(handlers) {
      return new GoogleIssueLayer(map, libs, handlers);
    },
    search: new GooglePlaceSearch(map),
    destroy() {
      if (me) me.map = null;
      container.replaceChildren();
    },
  };
}
