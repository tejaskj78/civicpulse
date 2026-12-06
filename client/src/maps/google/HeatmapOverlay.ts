/**
 * Complaint-density heatmap using deck.gl's HeatmapLayer on top of the Google
 * vector map (Google's own visualization.HeatmapLayer was removed in Maps JS
 * v3.65). deck.gl is loaded lazily the first time heatmap mode is opened.
 *
 * Weights are real counts: 1 per report, or the server's per-cell count when
 * the viewport is aggregated.
 */
import type { MapCell, MapPoint } from "../../types";

interface HeatDatum {
  lng: number;
  lat: number;
  w: number;
}

type DeckOverlay = import("@deck.gl/google-maps").GoogleMapsOverlay;

const COLOR_RANGE: [number, number, number][] = [
  [37, 99, 235],
  [14, 165, 233],
  [34, 197, 94],
  [234, 179, 8],
  [249, 115, 22],
  [239, 68, 68],
];

export class HeatmapOverlay {
  private overlay: DeckOverlay | null = null;
  private HeatmapLayerCtor: typeof import("@deck.gl/aggregation-layers").HeatmapLayer | null = null;
  private loading: Promise<void> | null = null;
  private visible = false;
  private data: HeatDatum[] = [];

  constructor(
    private readonly map: google.maps.Map,
    private readonly onError: (err: unknown) => void = console.error,
  ) {}

  private ensure(): Promise<void> {
    if (!this.loading) {
      this.loading = Promise.all([import("@deck.gl/google-maps"), import("@deck.gl/aggregation-layers")]).then(([gm, agg]) => {
        this.overlay = new gm.GoogleMapsOverlay({ layers: [] });
        this.HeatmapLayerCtor = agg.HeatmapLayer;
        this.render();
      });
    }
    return this.loading;
  }

  /** Never rejects: failures (e.g. no WebGL) are reported through onError. */
  async setVisible(visible: boolean): Promise<void> {
    this.visible = visible;
    try {
      if (visible) await this.ensure();
      this.render();
    } catch (err) {
      this.loading = null;
      this.visible = false;
      this.onError(err);
    }
  }

  setData(points: MapPoint[], cells: MapCell[]): void {
    this.data = points.length ? points.map((p) => ({ lng: p.lng, lat: p.lat, w: 1 })) : cells.map((c) => ({ lng: c.lng, lat: c.lat, w: c.count }));
    if (!this.visible) return;
    try {
      this.render();
    } catch (err) {
      this.onError(err);
    }
  }

  private render(): void {
    if (!this.overlay || !this.HeatmapLayerCtor) return;
    if (!this.visible) {
      this.overlay.setMap(null);
      return;
    }
    this.overlay.setProps({
      layers: [
        new this.HeatmapLayerCtor<HeatDatum>({
          id: "civicpulse-heat",
          data: this.data,
          getPosition: (d) => [d.lng, d.lat],
          getWeight: (d) => d.w,
          radiusPixels: 48,
          intensity: 1,
          threshold: 0.04,
          aggregation: "SUM",
          colorRange: COLOR_RANGE,
          pickable: false,
        }),
      ],
    });
    this.overlay.setMap(this.map);
  }

  destroy(): void {
    try {
      this.overlay?.setMap(null);
      this.overlay?.finalize();
    } catch {
      /* already torn down */
    }
    this.overlay = null;
  }
}
