/**
 * Free map engine: Leaflet + OpenStreetMap data, no API key or billing.
 *  - Street map: the official OpenStreetMap tiles (no key), darkened with a CSS
 *    filter (.cp-tiles-dark) to match the app's dark UI.
 *  - Satellite: Esri World Imagery.
 *  - Search: Photon (komoot), an OSM geocoder that allows search-as-you-type.
 * All three are free for light, attributed use (fine for development, demos
 * and student projects; see the OSM tile usage policy). For a high-traffic
 * production site, use your own tile server or a paid tile plan.
 */
import "leaflet/dist/leaflet.css";
import * as L from "leaflet";
import { normalizeLng } from "../../lib/geo";
import type { BBox } from "../../types";
import type { Camera, LatLng, MapEngine, PlaceSearch, PlaceSuggestion } from "../engine";
import { LeafletIssueLayer } from "./LeafletIssueLayer";

const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_type?: string;
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
    extent?: [number, number, number, number]; // [minLon, maxLat, maxLon, minLat]
  };
}

class PhotonSearch implements PlaceSearch {
  readonly attribution = "Search by Photon · © OpenStreetMap";

  constructor(private readonly map: L.Map) {}

  async suggest(query: string, signal: AbortSignal): Promise<PlaceSuggestion[]> {
    const c = this.map.getCenter();
    const params = new URLSearchParams({ q: query, limit: "6", lang: "en", lat: c.lat.toFixed(4), lon: normalizeLng(c.lng).toFixed(4) });
    const res = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
    if (!res.ok) throw new Error(`Search failed (${res.status})`);
    const json = (await res.json()) as { features: PhotonFeature[] };
    return json.features.map((f, i) => {
      const p = f.properties;
      const main = p.name ?? [p.street, p.housenumber].filter(Boolean).join(" ") ?? "Unnamed place";
      const secondary = [p.district, p.city, p.state, p.country].filter((x) => x && x !== main).join(", ");
      return { id: `${p.osm_type ?? "x"}${p.osm_id ?? i}`, main: main || "Unnamed place", secondary, ref: f };
    });
  }

  async go(s: PlaceSuggestion): Promise<string> {
    const f = s.ref as PhotonFeature;
    const [lng, lat] = f.geometry.coordinates;
    const ext = f.properties.extent;
    if (ext) this.map.fitBounds([[ext[3], ext[0]], [ext[1], ext[2]]], { padding: [40, 40], maxZoom: 17 });
    else this.map.setView([lat, lng], 16);
    return s.main;
  }

  reset() {}
}

function toBBox(map: L.Map): BBox | null {
  const b = map.getBounds();
  if (!b.isValid()) return null;
  const west = b.getWest();
  const east = b.getEast();
  const north = Math.min(85.06, b.getNorth());
  const south = Math.max(-85.06, b.getSouth());
  if (east - west >= 360) return { north, south, west: -180, east: 180 };
  return { north, south, west: normalizeLng(west), east: normalizeLng(east) };
}

export function createOsmEngine(container: HTMLElement, camera: Camera): MapEngine {
  const map = L.map(container, {
    center: [camera.center.lat, camera.center.lng],
    zoom: camera.zoom,
    zoomControl: false,
    worldCopyJump: true,
    minZoom: 2,
    maxZoom: 19,
    zoomSnap: 0.5,
  });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');

  const street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    className: "cp-tiles-dark",
    attribution: OSM_ATTRIBUTION,
  }).addTo(map);
  const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19,
    attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics",
  });

  let me: L.Marker | null = null;

  return {
    kind: "osm",
    getView() {
      const bbox = toBBox(map);
      return bbox ? { bbox, zoom: map.getZoom() } : null;
    },
    getCamera() {
      const c = map.getCenter();
      return { center: { lat: c.lat, lng: normalizeLng(c.lng) }, zoom: map.getZoom() };
    },
    onIdle(cb) {
      map.on("moveend", cb);
      // Leaflet's map is ready synchronously; report the first view too.
      const t = window.setTimeout(cb, 0);
      return () => {
        window.clearTimeout(t);
        map.off("moveend", cb);
      };
    },
    panTo(p: LatLng, minZoom?: number) {
      map.setView([p.lat, p.lng], Math.max(map.getZoom(), minZoom ?? 0));
    },
    setView(center, zoom) {
      map.setView([center.lat, center.lng], zoom);
    },
    zoomBy(delta) {
      map.setZoom(Math.round(map.getZoom()) + delta);
    },
    setMapType(type) {
      const [on, off] = type === "hybrid" ? [satellite, street] : [street, satellite];
      if (!map.hasLayer(on)) {
        map.removeLayer(off);
        on.addTo(map);
      }
    },
    showMyLocation(p) {
      if (!me) {
        me = L.marker([p.lat, p.lng], {
          icon: L.divIcon({ html: '<div class="cp-me"></div>', className: "cp-leaflet-icon", iconSize: [22, 22], iconAnchor: [11, 11] }),
          title: "Your location",
          zIndexOffset: 20_000,
          keyboard: false,
        });
      }
      me.setLatLng([p.lat, p.lng]).addTo(map);
    },
    createIssueLayer(handlers) {
      return new LeafletIssueLayer(map, handlers);
    },
    search: new PhotonSearch(map),
    destroy() {
      map.remove();
    },
  };
}
