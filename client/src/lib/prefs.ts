/** Per-browser display preferences (Settings page). Stored in localStorage. */
import { useCallback, useEffect, useState } from "react";
import type { DisplayMode } from "../types";

export interface Prefs {
  defaultMode: DisplayMode;
  mapType: "roadmap" | "hybrid";
  /** Where "Recenter" goes and where the map opens. null = the built-in default city. */
  home: { lat: number; lng: number; zoom: number } | null;
  liveUpdates: boolean;
}

const KEY = "civicpulse.prefs";
const DEFAULTS: Prefs = { defaultMode: "clusters", mapType: "roadmap", home: null, liveUpdates: true };

export function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

const listeners = new Set<(p: Prefs) => void>();

export function writePrefs(patch: Partial<Prefs>): Prefs {
  const next = { ...readPrefs(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l(next));
  return next;
}

export function usePrefs(): [Prefs, (patch: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState(readPrefs);
  useEffect(() => {
    listeners.add(setPrefs);
    return () => {
      listeners.delete(setPrefs);
    };
  }, []);
  return [prefs, useCallback((patch: Partial<Prefs>) => void writePrefs(patch), [])];
}
