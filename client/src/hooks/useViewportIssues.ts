/**
 * Viewport-driven data loading.
 *
 *  map idle ──debounce──▶ visible bbox ──▶ cache hit? ──yes──▶ show cached
 *                                             │no
 *                                             ▼
 *                    abort previous request, fetch padded + snapped bbox
 *
 * Realtime events are folded into the cache so the visible markers update in
 * place; aggregated views are refetched (debounced) instead.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchMap } from "../api/client";
import { padBBox, snapBBox } from "../lib/geo";
import type { MapEngine } from "../maps/engine";
import { filtersKey, matchesFilters } from "../lib/filters";
import { ViewportCache, type CacheEntry } from "../lib/viewportCache";
import type { BBox, Filters, MapPoint } from "../types";

const IDLE_DEBOUNCE_MS = 200;
const STALE_REFETCH_MS = 1500;
const PAD_RATIO = 0.25;

export interface ViewportMetrics {
  lastFetchMs: number | null;
  serverMs: number | null;
  cacheHits: number;
  fetches: number;
  aborted: number;
}

export interface ViewportIssuesState {
  entry: CacheEntry | null;
  view: BBox | null;
  /** The padded bbox the current data covers – used for realtime subscription. */
  loadedBBox: BBox | null;
  zoom: number;
  loading: boolean;
  error: string | null;
  /** Bumped when realtime events change the current entry in place. */
  rev: number;
}

/** Snap step ≈ a quarter of a 256px tile at this zoom. */
function snapStep(zoom: number): number {
  return 360 / 2 ** Math.max(0, Math.floor(zoom)) / 4;
}

export function useViewportIssues(engine: MapEngine | null, filters: Filters) {
  const cache = useRef(new ViewportCache());
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<number | undefined>(undefined);
  const staleRef = useRef<number | undefined>(undefined);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const metrics = useRef<ViewportMetrics>({ lastFetchMs: null, serverMs: null, cacheHits: 0, fetches: 0, aborted: 0 });

  const [state, setState] = useState<ViewportIssuesState>({ entry: null, view: null, loadedBBox: null, zoom: 0, loading: false, error: null, rev: 0 });
  const entryRef = useRef<CacheEntry | null>(null);
  entryRef.current = state.entry;

  const load = useCallback(
    (force = false) => {
      const current = engine?.getView();
      if (!current) return;
      const { bbox: view, zoom } = current;
      const f = filtersRef.current;
      const key = filtersKey(f);

      if (!force) {
        const hit = cache.current.find(key, view, zoom);
        if (hit) {
          metrics.current.cacheHits++;
          abortRef.current?.abort();
          setState((s) => ({ entry: hit, view, loadedBBox: hit.bbox, zoom, loading: false, error: null, rev: s.rev + 1 }));
          return;
        }
      }

      if (abortRef.current) {
        abortRef.current.abort();
        metrics.current.aborted++;
      }
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const fetchBBox = snapBBox(padBBox(view, PAD_RATIO), snapStep(zoom));
      setState((s) => ({ ...s, view, zoom, loading: true }));
      const t0 = performance.now();
      metrics.current.fetches++;

      fetchMap(fetchBBox, zoom, f, ctrl.signal)
        .then((response) => {
          if (ctrl.signal.aborted) return;
          metrics.current.lastFetchMs = Math.round(performance.now() - t0);
          metrics.current.serverMs = response.tookMs;
          const entry = cache.current.put({ filtersKey: key, zoom, bbox: fetchBBox, response, fetchedAt: Date.now() });
          setState((s) => ({ entry, view, loadedBBox: fetchBBox, zoom, loading: false, error: null, rev: s.rev + 1 }));
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
          const message = err instanceof ApiError ? err.message : "Couldn't reach the CivicPulse server.";
          setState((s) => ({ ...s, loading: false, error: message }));
        });
    },
    [engine],
  );

  // Debounced reload on every camera change.
  useEffect(() => {
    if (!engine) return;
    const off = engine.onIdle(() => {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => load(), IDLE_DEBOUNCE_MS);
    });
    return () => {
      off();
      window.clearTimeout(debounceRef.current);
    };
  }, [engine, load]);

  // Filters changed: reload immediately; the camera is untouched.
  const fKey = filtersKey(filters);
  useEffect(() => {
    load();
  }, [fKey, load]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      window.clearTimeout(staleRef.current);
    },
    [],
  );

  /** Fold a realtime create/update into the cache and the visible data. */
  const applyRealtime = useCallback(
    (point: MapPoint) => {
      const key = filtersKey(filtersRef.current);
      const changed = cache.current.applyRealtime(point, key, matchesFilters(point, filtersRef.current));
      const current = entryRef.current;
      if (!current || !changed.includes(current)) return;
      if (current.stale) {
        // Aggregated view: counts changed, refetch shortly (coalesces bursts).
        window.clearTimeout(staleRef.current);
        staleRef.current = window.setTimeout(() => load(true), STALE_REFETCH_MS);
        return;
      }
      setState((s) => (s.entry === current ? { ...s, rev: s.rev + 1 } : s));
    },
    [load],
  );

  const refresh = useCallback(() => {
    cache.current.clear();
    load(true);
  }, [load]);

  return { ...state, applyRealtime, refresh, metrics: metrics.current };
}
