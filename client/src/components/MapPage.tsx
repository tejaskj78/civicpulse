import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchDepartments, fetchIssue, invalidatePreview } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { config } from "../config";
import { useMapEngine } from "../hooks/useMapEngine";
import { useRealtime } from "../hooks/useRealtime";
import { useViewportIssues } from "../hooks/useViewportIssues";
import { EMPTY_FILTERS, activeFilterCount } from "../lib/filters";
import { bboxContainsPoint } from "../lib/geo";
import { usePrefs } from "../lib/prefs";
import { navigate, type Route } from "../lib/router";
import type { IssueLayer } from "../maps/engine";
import type { Department, DisplayMode, Filters, IssuePreview, MapPoint, Status } from "../types";
import { Banner, DebugHud, MapErrorState, StatsBar } from "./Chrome";
import { ActiveFilters, FilterPanel } from "./FilterPanel";
import { Icon } from "./Icon";
import { IssueList } from "./IssueList";
import { IssuePanel } from "./IssuePanel";
import { MapControls } from "./MapControls";
import { ReportFlow } from "./ReportFlow";
import { SearchBox } from "./SearchBox";

const DEBUG = new URLSearchParams(window.location.search).has("debug");

export function MapPage({ route }: { route: Route }) {
  const appRef = useRef<HTMLElement>(null);
  const auth = useAuth();
  const [prefs] = usePrefs();
  const reporting = route.page === "report-new";
  const mapEl = useRef<HTMLDivElement>(null);
  const { engine, error: mapError, fallbackReason } = useMapEngine(mapEl);

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [mode, setMode] = useState<DisplayMode>(prefs.defaultMode);
  const [mapType, setMapType] = useState<"roadmap" | "hybrid">(prefs.mapType);
  const [view, setView] = useState<"map" | "list">("map");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewRev, setPreviewRev] = useState(0);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [layer, setLayer] = useState<IssueLayer | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: "info" | "success" | "error" } | null>(null);
  const vp = useViewportIssues(engine, filters);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  // The issue layer (markers, clusters, heatmap) lives as long as the map.
  useEffect(() => {
    if (!engine) return;
    const l = engine.createIssueLayer({
      onSelect: setSelectedId,
      onError: (err) => {
        console.error("Heatmap failed", err);
        setNotice({ text: "Heatmap isn't available in this browser. Showing clusters instead.", tone: "info" });
        setMode("clusters");
      },
    });
    setLayer(l);
    if (DEBUG) (window as unknown as { __cpEngine?: unknown }).__cpEngine = engine;
    return () => l.destroy();
  }, [engine]);

  useEffect(() => {
    if (fallbackReason) setNotice({ text: fallbackReason, tone: "info" });
  }, [fallbackReason]);

  // Push data into the layers (no React per-marker rendering).
  const response = vp.entry?.response ?? null;
  useEffect(() => {
    if (!layer || !response) return;
    if (response.mode === "points") {
      layer.setCells([]);
      layer.setPoints(response.points);
    } else {
      layer.setPoints([]);
      layer.setCells(response.cells);
    }
    layer.setSelected(selectedRef.current);
  }, [layer, response, vp.rev]);

  useEffect(() => {
    layer?.setMode(mode);
  }, [layer, mode]);

  useEffect(() => {
    layer?.setSelected(selectedId);
  }, [layer, selectedId]);

  useEffect(() => {
    engine?.setMapType(mapType);
  }, [engine, mapType]);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchDepartments(ctrl.signal)
      .then(setDepartments)
      .catch(() => {
        /* filter just shows "All departments" */
      });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Realtime: fold events into the viewport cache.
  const realtime = useRealtime(
    {
      onCreated: (issue) => {
        if (prefs.liveUpdates) vp.applyRealtime(issue);
      },
      onUpdated: (issue) => {
        if (prefs.liveUpdates) vp.applyRealtime(issue);
        if (issue.id === selectedRef.current) {
          invalidatePreview(issue.id);
          setPreviewRev((r) => r + 1);
        }
      },
      onResync: vp.refresh,
    },
    vp.loadedBBox,
  );

  // Stats for what is on screen right now.
  const visiblePoints = useMemo(() => {
    if (!response || response.mode !== "points" || !vp.view) return [];
    const v = vp.view;
    return response.points.filter((p) => bboxContainsPoint(v, p.lat, p.lng));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response, vp.view, vp.rev]);

  const stats = useMemo(() => {
    if (!response) return { total: 0, counts: {} as Partial<Record<Status, number>> };
    if (response.mode === "aggregate") return { total: response.total, counts: response.statusCounts };
    const counts: Partial<Record<Status, number>> = {};
    for (const p of visiblePoints) counts[p.status] = (counts[p.status] ?? 0) + 1;
    return { total: visiblePoints.length, counts };
  }, [response, visiblePoints]);

  const selectFromList = useCallback(
    (p: MapPoint) => {
      setSelectedId(p.id);
      engine?.panTo({ lat: p.lat, lng: p.lng }, 16);
    },
    [engine],
  );

  const locate = useCallback(() => {
    if (!engine) return;
    if (!("geolocation" in navigator)) {
      setNotice({ text: "Your browser doesn't support location.", tone: "error" });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        engine.showMyLocation(here);
        engine.panTo(here, 15);
      },
      (err) => {
        setLocating(false);
        setNotice({ text: err.code === err.PERMISSION_DENIED ? "Location permission was denied." : "Couldn't get your location.", tone: "error" });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }, [engine]);

  const recenter = useCallback(() => {
    const home = prefs.home;
    if (home) engine?.setView({ lat: home.lat, lng: home.lng }, home.zoom);
    else engine?.setView(config.defaultCenter, config.defaultZoom);
  }, [engine, prefs.home]);

  // Reporting needs an account.
  useEffect(() => {
    if (reporting && !auth.loading && !auth.user) navigate("#/login?next=report");
  }, [reporting, auth.loading, auth.user]);
  useEffect(() => {
    if (reporting) {
      setSelectedId(null);
      setFiltersOpen(false);
    }
  }, [reporting]);

  // Deep link: #/map?issue=<id> (from Reports, "View on map", or after submitting).
  const linkedIssue = route.params.get("issue");
  useEffect(() => {
    if (!engine || !linkedIssue) return;
    const ctrl = new AbortController();
    fetchIssue(linkedIssue, ctrl.signal)
      .then(({ issue }) => {
        engine.panTo({ lat: issue.latitude, lng: issue.longitude }, 16);
        setSelectedId(issue.id);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setNotice({ text: "That report could not be found.", tone: "error" });
      });
    return () => ctrl.abort();
  }, [engine, linkedIssue]);

  const onSubmitted = useCallback(
    (issue: IssuePreview) => {
      setNotice({ text: "Thanks! Your report was submitted and is now on the map.", tone: "success" });
      vp.refresh();
      navigate(`#/map?issue=${encodeURIComponent(issue.id)}`);
    },
    [vp],
  );

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void appRef.current?.requestFullscreen?.();
  }, []);

  const closePanel = useCallback(() => setSelectedId(null), []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const activeCount = activeFilterCount(filters);
  const aggregated = response?.mode === "aggregate";

  return (
    <main className="cp-stage" ref={appRef}>
        {/* className must stay constant: Leaflet adds its own classes to this element. */}
        <div ref={mapEl} className="cp-map" data-provider={engine?.kind ?? "loading"} aria-label="City issues map" role="application" />
        {mapError && <MapErrorState error={mapError} />}

        {!mapError && (
          <>
            <div className="cp-topbar">
              <div className="cp-card cp-topbar__main">
                <SearchBox engine={engine} />
                <button className={`cp-btn cp-btn--ghost ${filtersOpen ? "is-on" : ""}`} onClick={() => setFiltersOpen((o) => !o)} aria-expanded={filtersOpen}>
                  <Icon name="filter" size={16} /> Filters
                  {activeCount > 0 && <span className="cp-badge">{activeCount}</span>}
                </button>
                <div className="cp-segmented cp-viewtoggle" role="radiogroup" aria-label="View">
                  <button role="radio" aria-checked={view === "map"} onClick={() => setView("map")}>
                    <Icon name="map" size={15} /> Map
                  </button>
                  <button role="radio" aria-checked={view === "list"} onClick={() => setView("list")}>
                    <Icon name="list" size={15} /> List
                  </button>
                </div>
                <button className="cp-btn cp-btn--report" onClick={() => navigate(auth.user ? "#/report-new" : "#/login?next=report")} disabled={reporting}>
                  <Icon name="megaphone" size={16} /> <span>Report issue</span>
                </button>
                {vp.loading && <span className="cp-progress" aria-label="Loading reports" />}
              </div>
              <ActiveFilters filters={filters} onChange={setFilters} departments={departments} />
              {filtersOpen && !reporting && (
                <FilterPanel
                  filters={filters}
                  onChange={setFilters}
                  departments={departments}
                  resultCount={response ? stats.total : null}
                  loading={vp.loading}
                  onClose={() => setFiltersOpen(false)}
                />
              )}
            </div>

            {view === "list" && response && (
              <IssueList points={visiblePoints} aggregated={aggregated} total={response.total} selectedId={selectedId} onSelect={selectFromList} />
            )}

            {response && <StatsBar total={stats.total} counts={stats.counts} aggregated={aggregated} realtime={realtime} />}

            <MapControls
              engine={engine}
              mode={mode}
              onMode={setMode}
              mapType={mapType}
              onMapType={setMapType}
              onLocate={locate}
              locating={locating}
              onRecenter={recenter}
              fullscreen={fullscreen}
              onFullscreen={toggleFullscreen}
            />

            {selectedId && !reporting && <IssuePanel id={selectedId} rev={previewRev} onClose={closePanel} />}
            {reporting && engine && auth.user && <ReportFlow engine={engine} onCancel={() => navigate("#/map")} onSubmitted={onSubmitted} />}

            <div className="cp-toasts">
              {vp.error && <Banner message={vp.error} onRetry={vp.refresh} />}
              {notice && <Banner message={notice.text} tone={notice.tone} />}
              {response && response.total === 0 && activeCount === 0 && !reporting && !vp.loading && (
                <div className="cp-card cp-empty-map">
                  <strong>No complaints reported in this area yet.</strong>
                  <span className="cp-muted">Seen a pothole, garbage or a broken streetlight? Be the first to report it.</span>
                  <button className="cp-btn cp-btn--primary cp-btn--auto" onClick={() => navigate(auth.user ? "#/report-new" : "#/login?next=report")}>
                    <Icon name="megaphone" size={16} /> Report an issue
                  </button>
                </div>
              )}
              {aggregated && mode !== "heatmap" && (
                <div className="cp-hint">Busy area: showing grouped counts. Zoom in to see individual reports.</div>
              )}
            </div>

            {DEBUG && <DebugHud metrics={vp.metrics} layer={layer?.stats ?? null} mode={response?.mode ?? "-"} zoom={engine?.getView()?.zoom ?? 0} provider={engine?.kind ?? "-"} />}
          </>
        )}
    </main>
  );
}
