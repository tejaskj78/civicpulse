/**
 * Creates the map exactly once for the container and picks the provider:
 *   VITE_MAP_PROVIDER=google|osm forces one; "auto" (default) uses Google when
 *   a key + Map ID are set and load, otherwise free OpenStreetMap.
 * If Google later rejects the key, the map switches to OpenStreetMap in place.
 * Re-renders and React StrictMode never recreate it, so the camera survives.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { config } from "../config";
import { readPrefs } from "../lib/prefs";
import type { Camera, MapEngine } from "../maps/engine";

const CAMERA_KEY = "civicpulse.camera";

function readSavedCamera(): Camera | null {
  try {
    const raw = sessionStorage.getItem(CAMERA_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { lat: number; lng: number; zoom: number };
    if ([v.lat, v.lng, v.zoom].every(Number.isFinite)) return { center: { lat: v.lat, lng: v.lng }, zoom: v.zoom };
  } catch {
    /* storage unavailable */
  }
  return null;
}

function saveCamera(engine: MapEngine): void {
  const c = engine.getCamera();
  if (!c) return;
  try {
    sessionStorage.setItem(CAMERA_KEY, JSON.stringify({ lat: c.center.lat, lng: c.center.lng, zoom: c.zoom }));
  } catch {
    /* ignore */
  }
}

export interface MapEngineState {
  engine: MapEngine | null;
  error: Error | null;
  /** Why the app is on OpenStreetMap instead of Google, if it fell back. */
  fallbackReason: string | null;
}

const wantsGoogle = () =>
  config.mapProvider === "google" || (config.mapProvider === "auto" && !!config.googleMapsApiKey && !!config.mapId);

export function useMapEngine(containerRef: RefObject<HTMLDivElement | null>): MapEngineState {
  const engineRef = useRef<MapEngine | null>(null);
  const creating = useRef<Promise<void> | null>(null);
  // A ref, not a per-effect flag: StrictMode runs the effect twice but the map
  // is created once, and the result must reach the *current* mount.
  const alive = useRef(false);
  const [state, setState] = useState<MapEngineState>({ engine: null, error: null, fallbackReason: null });

  useEffect(() => {
    alive.current = true;
    const container = containerRef.current;
    if (!container) return;

    const startOsm = async (reason: string | null, camera: Camera) => {
      const { createOsmEngine } = await import("../maps/osm/osmEngine");
      const engine = createOsmEngine(container, camera);
      engine.onIdle(() => saveCamera(engine));
      engineRef.current = engine;
      if (alive.current) setState({ engine, error: null, fallbackReason: reason });
    };

    const create = async () => {
      const home = readPrefs().home;
      const camera = readSavedCamera() ?? (home ? { center: { lat: home.lat, lng: home.lng }, zoom: home.zoom } : { center: config.defaultCenter, zoom: config.defaultZoom });
      if (wantsGoogle()) {
        try {
          const [{ createGoogleEngine }, { onMapsAuthFailure }] = await Promise.all([
            import("../maps/google/googleEngine"),
            import("../maps/google/loader"),
          ]);
          const engine = await createGoogleEngine(container, camera);
          engine.onIdle(() => saveCamera(engine));
          engineRef.current = engine;
          if (alive.current) setState({ engine, error: null, fallbackReason: null });
          onMapsAuthFailure(() => {
            // Bad key / referrer: swap to OpenStreetMap at the same camera.
            const cam = engine.getCamera() ?? camera;
            engine.destroy();
            void startOsm("Google Maps rejected the API key, so the free OpenStreetMap is shown instead.", cam);
          });
          return;
        } catch (err) {
          if (config.mapProvider === "google") throw err;
          await startOsm(`Google Maps couldn't load (${err instanceof Error ? err.message : String(err)}). Showing the free OpenStreetMap instead.`, camera);
          return;
        }
      }
      await startOsm(null, camera);
    };

    if (engineRef.current) {
      setState((s) => ({ ...s, engine: engineRef.current }));
    } else if (!creating.current) {
      creating.current = create().catch((err: unknown) => {
        if (alive.current) setState({ engine: null, error: err instanceof Error ? err : new Error(String(err)), fallbackReason: null });
      });
    }
    return () => {
      alive.current = false;
    };
  }, [containerRef]);

  return state;
}
