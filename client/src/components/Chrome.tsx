/** Smaller pieces of the map screen: sidebar, stats strip, banners, debug HUD. */
import { useAuth } from "../auth/AuthContext";
import type { RealtimeStatus } from "../hooks/useRealtime";
import type { Route } from "../lib/router";
import type { ViewportMetrics } from "../hooks/useViewportIssues";
import type { LayerStats } from "../maps/engine";
import { STATUS_META } from "../maps/markerStyles";
import { STATUSES, type Status } from "../types";
import { Icon, type IconName } from "./Icon";

const NAV: { icon: IconName; label: string; href: string; page: Route["page"][] }[] = [
  { icon: "map", label: "City map", href: "#/map", page: ["map"] },
  { icon: "list", label: "Reports", href: "#/reports", page: ["reports", "report"] },
  { icon: "chart", label: "Analytics", href: "#/analytics", page: ["analytics"] },
  { icon: "settings", label: "Settings", href: "#/settings", page: ["settings"] },
];

export function Sidebar({ route }: { route: Route }) {
  const { user } = useAuth();
  return (
    <nav className="cp-sidebar" aria-label="Main">
      <a className="cp-logo" href="#/map" aria-label="CivicPulse home">
        <span>C</span>
      </a>
      {NAV.map((n) => {
        const active = n.page.includes(route.page);
        return (
          <a key={n.label} href={n.href} className={active ? "is-active" : undefined} aria-current={active ? "page" : undefined} title={n.label}>
            <Icon name={n.icon} size={20} />
            <span className="cp-nav-label">{n.label}</span>
          </a>
        );
      })}
      <a
        className={`cp-sidebar__account ${route.page === "login" ? "is-active" : ""}`}
        href={user ? "#/settings" : "#/login"}
        title={user ? `${user.name} (${user.role.toLowerCase()})` : "Sign in"}
      >
        {user ? <span className="cp-avatar">{user.name.slice(0, 1).toUpperCase()}</span> : <Icon name="user" size={20} />}
        <span className="cp-nav-label">{user ? "Account" : "Sign in"}</span>
      </a>
    </nav>
  );
}

export function StatsBar({ total, counts, aggregated, realtime }: { total: number; counts: Partial<Record<Status, number>>; aggregated: boolean; realtime: RealtimeStatus }) {
  return (
    <div className="cp-card cp-stats" aria-live="polite">
      <span className={`cp-live cp-live--${realtime}`} title={realtime === "live" ? "Live updates on" : realtime === "offline" ? "Live updates offline" : "Connecting…"}>
        <Icon name="dot" size={12} /> {realtime === "live" ? "Live" : realtime === "offline" ? "Offline" : "…"}
      </span>
      <strong>{total.toLocaleString()}</strong>
      <span className="cp-muted">{aggregated ? "in area" : "in view"}</span>
      <span className="cp-stats__sep" />
      {STATUSES.map((s) =>
        counts[s] ? (
          <span key={s} className="cp-stats__item" title={STATUS_META[s].label}>
            <span className="cp-dot" style={{ background: STATUS_META[s].color }} />
            {counts[s]!.toLocaleString()}
            <span className="cp-sr"> {STATUS_META[s].label}</span>
          </span>
        ) : null,
      )}
    </div>
  );
}

export function Banner({ message, onRetry, tone = "error" }: { message: string; onRetry?(): void; tone?: "info" | "success" | "error" }) {
  return (
    <div className={`cp-banner cp-banner--${tone}`} role={tone === "error" ? "alert" : "status"}>
      <Icon name={tone === "success" ? "check" : "alert"} />
      <span>{message}</span>
      {onRetry && (
        <button className="cp-link" onClick={onRetry}>
          <Icon name="refresh" size={15} /> Retry
        </button>
      )}
    </div>
  );
}

export function MapErrorState({ error }: { error: Error }) {
  return (
    <div className="cp-fatal" role="alert">
      <div className="cp-card">
        <Icon name="alert" size={28} />
        <h1>The map couldn't load</h1>
        <p>{error.message}</p>
        <p className="cp-muted">Check your internet connection. If you set VITE_MAP_PROVIDER=google, check the key and Map ID (docs/GOOGLE_CLOUD_SETUP.md).</p>
        <button className="cp-btn cp-btn--primary" onClick={() => window.location.reload()}>
          <Icon name="refresh" size={16} /> Try again
        </button>
      </div>
    </div>
  );
}

export function DebugHud({ metrics, layer, mode, zoom, provider }: { metrics: ViewportMetrics; layer: LayerStats | null; mode: string; zoom: number; provider: string }) {
  return (
    <pre className="cp-debug" aria-hidden="true">
      {[
        `map ${provider}  zoom ${zoom.toFixed(2)}  data ${mode}`,
        `fetch ${metrics.lastFetchMs ?? "-"}ms (server ${metrics.serverMs ?? "-"}ms)`,
        `fetches ${metrics.fetches}  cache hits ${metrics.cacheHits}  aborted ${metrics.aborted}`,
        layer ? `markers ${layer.markers}  cells ${layer.cells}` : "",
        layer ? `diff ${layer.lastDiffMs}ms  +${layer.added} -${layer.removed} ~${layer.updated}` : "",
      ].join("\n")}
    </pre>
  );
}
