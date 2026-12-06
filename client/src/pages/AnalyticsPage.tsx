import { useEffect, useState, type ReactNode } from "react";
import { fetchAnalytics } from "../api/client";
import { BarList } from "../charts/BarList";
import { TrendChart } from "../charts/TrendChart";
import { CategoryLabel } from "../components/Badges";
import { Icon } from "../components/Icon";
import { CATEGORY_LABEL, STATUS_META } from "../maps/markerStyles";
import { CATEGORIES, STATUSES, type AnalyticsSummary } from "../types";

// Validated pair for the dark surface (dataviz validator: CVD ΔE 28, contrast ≥ 3:1).
const REPORTED = "#338ced";
const RESOLVED = "#0aac23";

function formatHours(h: number | null): string {
  if (h === null) return "—";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} h`;
  return `${(h / 24).toFixed(1)} days`;
}

function ChartCard({ title, subtitle, table, children }: { title: string; subtitle?: string; table: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="cp-card cp-chart-card">
      <header>
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="cp-muted">{subtitle}</p>}
        </div>
        <button className="cp-link" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}>
          {asTable ? "Show chart" : "Show table"}
        </button>
      </header>
      {asTable ? table : children}
    </section>
  );
}

export function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchAnalytics(days, ctrl.signal)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err: unknown) => !ctrl.signal.aborted && setError(err instanceof Error ? err.message : "Couldn't load analytics."));
    return () => ctrl.abort();
  }, [days]);

  const categories = data ? CATEGORIES.map((c) => ({ c, n: data.byCategory[c] ?? 0 })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n) : [];
  const statuses = data ? STATUSES.map((s) => ({ s, n: data.byStatus[s] ?? 0 })).filter((x) => x.n > 0) : [];
  const reportedInRange = data?.daily.reduce((s, d) => s + d.created, 0) ?? 0;
  const resolvedInRange = data?.daily.reduce((s, d) => s + d.resolved, 0) ?? 0;

  return (
    <main className="cp-page">
      <header className="cp-page__head">
        <div>
          <h1>Analytics</h1>
          <p className="cp-muted">Live numbers from every complaint in CivicPulse.</p>
        </div>
        <div className="cp-segmented" role="radiogroup" aria-label="Time range">
          {[7, 30, 90].map((d) => (
            <button key={d} role="radio" aria-checked={days === d} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </div>
      </header>

      {error && (
        <p className="cp-form-error" role="alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      )}
      {!data && !error && <div className="cp-skel cp-skel--block" />}

      {data && data.total === 0 && (
        <div className="cp-card cp-empty">
          <Icon name="chart" size={28} />
          <strong>No complaints yet, so there's nothing to analyse.</strong>
          <span className="cp-muted">Charts appear here as soon as the first reports come in.</span>
          <a className="cp-btn cp-btn--primary cp-btn--auto" href="#/report-new">
            <Icon name="megaphone" size={16} /> Report an issue
          </a>
        </div>
      )}

      {data && data.total > 0 && (
        <>
          <div className="cp-kpis">
            <div className="cp-card cp-kpi">
              <span className="cp-muted">Total reports</span>
              <strong>{data.total.toLocaleString()}</strong>
            </div>
            <div className="cp-card cp-kpi">
              <span className="cp-muted">Open</span>
              <strong>{data.open.toLocaleString()}</strong>
            </div>
            <div className="cp-card cp-kpi">
              <span className="cp-muted">Resolved</span>
              <strong>{data.resolved.toLocaleString()}</strong>
              <small className="cp-muted">{data.resolutionRate === null ? "" : `${Math.round(data.resolutionRate * 100)}% of all reports`}</small>
            </div>
            <div className="cp-card cp-kpi">
              <span className="cp-muted">Median time to resolve</span>
              <strong>{formatHours(data.medianResolutionHours)}</strong>
              <small className="cp-muted">{data.resolved ? `across ${data.resolved} resolved` : "nothing resolved yet"}</small>
            </div>
          </div>

          <ChartCard
            title="Reported vs resolved"
            subtitle={`Last ${days} days · ${reportedInRange} reported, ${resolvedInRange} resolved`}
            table={
              <div className="cp-table-wrap">
                <table className="cp-table cp-table--compact">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Reported</th>
                      <th>Resolved</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.daily].reverse().map((d) => (
                      <tr key={d.day}>
                        <td>{d.day}</td>
                        <td>{d.created}</td>
                        <td>{d.resolved}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            }
          >
            <TrendChart
              days={data.daily.map((d) => d.day)}
              series={[
                { key: "created", label: "Reported", color: REPORTED, values: data.daily.map((d) => d.created) },
                { key: "resolved", label: "Resolved", color: RESOLVED, values: data.daily.map((d) => d.resolved) },
              ]}
            />
          </ChartCard>

          <div className="cp-grid-2">
            <ChartCard
              title="By category"
              subtitle="All time"
              table={
                <table className="cp-table cp-table--compact">
                  <tbody>
                    {categories.map(({ c, n }) => (
                      <tr key={c}>
                        <td>{CATEGORY_LABEL[c]}</td>
                        <td>{n}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            >
              <BarList items={categories.map(({ c, n }) => ({ key: c, label: <CategoryLabel category={c} />, value: n }))} color={REPORTED} />
            </ChartCard>

            <ChartCard
              title="By status"
              subtitle="Where every report stands now"
              table={
                <table className="cp-table cp-table--compact">
                  <tbody>
                    {statuses.map(({ s, n }) => (
                      <tr key={s}>
                        <td>{STATUS_META[s].label}</td>
                        <td>{n}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            >
              <BarList
                items={statuses.map(({ s, n }) => ({
                  key: s,
                  label: (
                    <span className="cp-cat">
                      <span className="cp-dot" style={{ background: STATUS_META[s].color }} />
                      {STATUS_META[s].label}
                    </span>
                  ),
                  value: n,
                  color: STATUS_META[s].color,
                }))}
              />
            </ChartCard>
          </div>

          <section className="cp-card cp-chart-card">
            <header>
              <div>
                <h2>Departments</h2>
                <p className="cp-muted">Open and resolved reports per department</p>
              </div>
            </header>
            <div className="cp-table-wrap">
              <table className="cp-table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Open</th>
                    <th>Resolved</th>
                    <th>Resolved share</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byDepartment.map((d) => {
                    const all = d.open + d.resolved;
                    return (
                      <tr key={d.id ?? "none"}>
                        <td>{d.name}</td>
                        <td>{d.open}</td>
                        <td>{d.resolved}</td>
                        <td>{all ? `${Math.round((d.resolved / all) * 100)}%` : <span className="cp-muted">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
