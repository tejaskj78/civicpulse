/**
 * Single place where the Maps JavaScript API is configured and loaded.
 * Uses the functional API of @googlemaps/js-api-loader v2.
 */
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { config } from "../../config";

export interface MapsLibs {
  maps: google.maps.MapsLibrary;
  marker: google.maps.MarkerLibrary;
  core: google.maps.CoreLibrary;
}

let configured = false;
let libsPromise: Promise<MapsLibs> | null = null;
let authFailed = false;
const authListeners = new Set<() => void>();

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

export class MapsConfigError extends Error {}

/** Load the core libraries once; repeated calls share the same promise. */
export function loadMaps(): Promise<MapsLibs> {
  if (libsPromise) return libsPromise;
  if (!config.googleMapsApiKey) {
    return Promise.reject(new MapsConfigError("VITE_GOOGLE_MAPS_API_KEY is not set. Add it to client/.env.local."));
  }
  if (!config.mapId) {
    return Promise.reject(new MapsConfigError("VITE_GOOGLE_MAPS_MAP_ID is not set. Advanced Markers need a Map ID."));
  }
  if (!configured) {
    // Google calls this global when the key is invalid / referrer not allowed.
    window.gm_authFailure = () => {
      authFailed = true;
      authListeners.forEach((fn) => fn());
    };
    setOptions({ key: config.googleMapsApiKey, v: "weekly", mapIds: [config.mapId] });
    configured = true;
  }
  libsPromise = Promise.all([importLibrary("maps"), importLibrary("marker"), importLibrary("core")])
    .then(([maps, marker, core]) => ({ maps, marker, core }))
    .catch((err: unknown) => {
      libsPromise = null; // allow retry
      throw err;
    });
  return libsPromise;
}

/** Places is loaded lazily, only when the user starts searching. */
export function loadPlaces(): Promise<google.maps.PlacesLibrary> {
  return loadMaps().then(() => importLibrary("places"));
}

export function onMapsAuthFailure(fn: () => void): () => void {
  if (authFailed) fn();
  authListeners.add(fn);
  return () => authListeners.delete(fn);
}
