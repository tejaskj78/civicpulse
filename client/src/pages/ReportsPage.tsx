import { useEffect, useState } from "react";
import { listIssues, updateIssue, type ListQuery } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { CategoryLabel, SeverityTag, StatusPill, dateFmt } from "../components/Badges";
import { Icon } from "../components/Icon";
import { relativeTime } from "../components/IssueList";
import { CATEGORY_LABEL, STATUS_META } from "../maps/markerStyles";
import { navigate } from "../lib/router";
import { CATEGORIES, STATUSES, type IssueList, type Status } from "../types";

const PAGE_SIZE = 20;

export function ReportsPage() {
  const auth = useAuth();
  const [query, setQuery] = useState<ListQuery>({ sort: "newest", page: 1 });
  const [search, setSearch] = useState("");
  const [data, setData] = useState<IssueList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rev, setRev] = useState(0);

  // Debounce the search box.
  useEffect(() => {
    const t = window.setTimeout(() => setQuery((q) => (q.q === (search.trim() || undefined) ? q : { ...q, q: search.trim() || undefined, page: 1 })), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    listIssues({ ...query, pageSize: PAGE_SIZE }, ctrl.signal)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : "Couldn't load reports.");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [query, rev]);

  const set = (patch: Partial<ListQuery>) => setQuery((q) => ({ ...q, ...patch, page: patch.page ?? 1 }));

  async function changeStatus(id: string, status: Status) {
    try {
      await updateIssue(id, { status });
      setRev((r) => r + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update the status.");
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const filtered = !!(query.q || query.status || query.category || query.mine);

  return (
    <main className="cp-page">
      <header className="cp-page__head">
        <div>
          <h1>Reports</h1>
          <p className="cp-muted">{data ? `${data.total.toLocaleString()} complaint${data.total === 1 ? "" : "s"}${filtered ? " match" : " in total"}` : "Loading…"}</p>
        </div>
        <a className="cp-btn cp-btn--primary cp-btn--auto" href={auth.user ? "#/report-new" : "#/login?next=report"}>
          <Icon name="megaphone" size={16} /> Report an issue
        </a>
      </header>

      <div className="cp-toolbar">
        <label className="cp-search cp-card cp-toolbar__search">
          <Icon name="search" />
          <input type="search" placeholder="Search title, description or address" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search reports" />
        </label>
        <select className="cp-select" value={query.status ?? ""} onChange={(e) => set({ status: e.target.value as Status | "" })} aria-label="Status">
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_META[s].label}
            </option>
          ))}
        </select>
        <select className="cp-select" value={query.category ?? ""} onChange={(e) => set({ category: e.target.value as ListQuery["category"] })} aria-label="Category">
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
        <select className="cp-select" value={query.sort} onChange={(e) => set({ sort: e.target.value as ListQuery["sort"] })} aria-label="Sort">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="severity">Most severe</option>
          <option value="support">Most supported</option>
        </select>
        {auth.user && (
          <button className={`cp-chip ${query.mine ? "" : ""}`} aria-pressed={!!query.mine} onClick={() => set({ mine: !query.mine })}>
            <Icon name="user" size={14} /> My reports
          </button>
        )}
      </div>

      {error && (
        <p className="cp-form-error" role="alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      )}

      <div className="cp-card cp-table-wrap" aria-busy={loading}>
        {data && data.issues.length === 0 ? (
          <div className="cp-empty">
            <Icon name="list" size={26} />
            <strong>{filtered ? "No reports match these filters." : "No complaints have been reported yet."}</strong>
            {!filtered && <span className="cp-muted">Reports submitted from the map will appear here.</span>}
          </div>
        ) : (
          <table className="cp-table">
            <thead>
              <tr>
                <th>Report</th>
                <th className="cp-hide-sm">Category</th>
                <th>Status</th>
                <th className="cp-hide-sm">Severity</th>
                <th className="cp-hide-sm">Department</th>
                <th className="cp-hide-sm">Reported</th>
              </tr>
            </thead>
            <tbody>
              {(data?.issues ?? []).map((i) => (
                <tr key={i.id} onClick={() => navigate(`#/reports/${encodeURIComponent(i.id)}`)} className="cp-table__row">
                  <td>
                    <a href={`#/reports/${encodeURIComponent(i.id)}`} className="cp-table__title" onClick={(e) => e.stopPropagation()}>
                      {i.title}
                    </a>
                    <small className="cp-muted">{i.address}</small>
                  </td>
                  <td className="cp-hide-sm">
                    <CategoryLabel category={i.category} />
                  </td>
                  <td onClick={(e) => auth.isOfficial && e.stopPropagation()}>
                    {auth.isOfficial ? (
                      <select className="cp-select cp-select--sm" value={i.status} onChange={(e) => void changeStatus(i.id, e.target.value as Status)} aria-label={`Status of ${i.title}`}>
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {STATUS_META[s].label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <StatusPill status={i.status} />
                    )}
                  </td>
                  <td className="cp-hide-sm">
                    <SeverityTag severity={i.severity} />
                  </td>
                  <td className="cp-hide-sm">{i.department?.name ?? <span className="cp-muted">Unassigned</span>}</td>
                  <td className="cp-hide-sm" title={dateFmt.format(new Date(i.createdAt))}>
                    {relativeTime(i.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data && pages > 1 && (
        <nav className="cp-pager" aria-label="Pages">
          <button className="cp-btn cp-btn--ghost" disabled={query.page === 1} onClick={() => set({ page: (query.page ?? 1) - 1 })}>
            Previous
          </button>
          <span className="cp-muted">
            Page {query.page} of {pages}
          </span>
          <button className="cp-btn cp-btn--ghost" disabled={(query.page ?? 1) >= pages} onClick={() => set({ page: (query.page ?? 1) + 1 })}>
            Next
          </button>
        </nav>
      )}
    </main>
  );
}
