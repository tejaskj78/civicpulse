const env = import.meta.env;

function parseCenter(raw: string | undefined): { lat: number; lng: number } {
  const [lat, lng] = (raw ?? "").split(",").map(Number);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat: lat!, lng: lng! };
  return { lat: 12.9716, lng: 77.5946 }; // Bengaluru
}

export type MapProvider = "auto" | "google" | "osm";

const provider = ((env.VITE_MAP_PROVIDER as string | undefined) ?? "auto").toLowerCase();

export const config = {
  /** "auto": Google when a key + Map ID are set, else free OpenStreetMap. */
  mapProvider: (["auto", "google", "osm"].includes(provider) ? provider : "auto") as MapProvider,
  googleMapsApiKey: (env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? "",
  /** Required for Advanced Markers. Create one in Cloud Console → Map Management. */
  mapId: (env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) ?? "",
  /** Empty → same origin (Vite dev proxy / reverse proxy). */
  apiUrl: ((env.VITE_API_URL as string | undefined) ?? "").replace(/\/$/, ""),
  defaultCenter: parseCenter(env.VITE_DEFAULT_CENTER as string | undefined),
  defaultZoom: Number(env.VITE_DEFAULT_ZOOM ?? 12),
  /** Biases Places autocomplete; comma-separated CLDR codes, e.g. "in". */
  regionCodes: ((env.VITE_PLACES_REGION_CODES as string | undefined) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  /** localStorage key that holds the user's JWT in the host CivicPulse app. */
  authTokenStorageKey: (env.VITE_AUTH_TOKEN_STORAGE_KEY as string | undefined) ?? "civicpulse.token",
};

export function writeAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(config.authTokenStorageKey, token);
    else localStorage.removeItem(config.authTokenStorageKey);
  } catch {
    /* storage unavailable: the session lasts until reload */
  }
}

export function readAuthToken(): string | null {
  try {
    return localStorage.getItem(config.authTokenStorageKey);
  } catch {
    return null;
  }
}
