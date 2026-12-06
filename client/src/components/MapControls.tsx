import type { MapEngine } from "../maps/engine";
import type { DisplayMode } from "../types";
import { Icon } from "./Icon";

interface Props {
  engine: MapEngine | null;
  mode: DisplayMode;
  onMode(m: DisplayMode): void;
  mapType: "roadmap" | "hybrid";
  onMapType(t: "roadmap" | "hybrid"): void;
  onLocate(): void;
  locating: boolean;
  onRecenter(): void;
  fullscreen: boolean;
  onFullscreen(): void;
}

const MODES: { value: DisplayMode; label: string }[] = [
  { value: "markers", label: "Pins" },
  { value: "clusters", label: "Clusters" },
  { value: "heatmap", label: "Heatmap" },
];

export function MapControls(p: Props) {
  return (
    <>
      <div className="cp-modes cp-card" role="radiogroup" aria-label="Display mode">
        {MODES.map((m) => (
          <button key={m.value} role="radio" aria-checked={p.mode === m.value} onClick={() => p.onMode(m.value)}>
            {m.label}
          </button>
        ))}
      </div>

      <div className="cp-controls">
        <div className="cp-card cp-control-group">
          <button
            className="cp-icon-btn"
            aria-label={p.mapType === "roadmap" ? "Switch to satellite" : "Switch to map"}
            title={p.mapType === "roadmap" ? "Satellite" : "Map"}
            onClick={() => p.onMapType(p.mapType === "roadmap" ? "hybrid" : "roadmap")}
          >
            <Icon name="layers" />
          </button>
        </div>
        <div className="cp-card cp-control-group">
          <button className="cp-icon-btn" aria-label="Zoom in" onClick={() => p.engine?.zoomBy(1)}>
            <Icon name="plus" />
          </button>
          <button className="cp-icon-btn" aria-label="Zoom out" onClick={() => p.engine?.zoomBy(-1)}>
            <Icon name="minus" />
          </button>
        </div>
        <div className="cp-card cp-control-group">
          <button className="cp-icon-btn" aria-label="Show my location" title="My location" onClick={p.onLocate} aria-busy={p.locating}>
            {p.locating ? <span className="cp-spinner" /> : <Icon name="locate" />}
          </button>
          <button className="cp-icon-btn" aria-label="Recenter map" title="Recenter" onClick={p.onRecenter}>
            <Icon name="home" />
          </button>
          <button className="cp-icon-btn" aria-label={p.fullscreen ? "Exit fullscreen" : "Fullscreen"} onClick={p.onFullscreen}>
            <Icon name={p.fullscreen ? "shrink" : "expand"} />
          </button>
        </div>
      </div>
    </>
  );
}
