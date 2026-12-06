import { CATEGORY_LABEL, SEVERITY_META, STATUS_META, categoryIconSvg } from "../maps/markerStyles";
import type { MapPoint } from "../types";

const MAX_ROWS = 200;
const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function relativeTime(iso: string, now = Date.now()): string {
  const diff = (new Date(iso).getTime() - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return rtf.format(Math.round(diff / (86400 * 30)), "month");
}

interface Props {
  points: MapPoint[];
  aggregated: boolean;
  total: number;
  selectedId: string | null;
  onSelect(p: MapPoint): void;
}

export function IssueList({ points, aggregated, total, selectedId, onSelect }: Props) {
  if (aggregated) {
    return (
      <div className="cp-card cp-list cp-empty">
        <p>{total.toLocaleString()} reports in this area.</p>
        <small className="cp-muted">Zoom in to list individual reports.</small>
      </div>
    );
  }
  const rows = [...points].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_ROWS);
  return (
    <div className="cp-card cp-list" role="region" aria-label="Reports in view">
      <header className="cp-list__head">
        <h2>Reports in view</h2>
        <span className="cp-muted">
          {points.length > MAX_ROWS ? `Newest ${MAX_ROWS} of ${points.length.toLocaleString()}` : points.length.toLocaleString()}
        </span>
      </header>
      {rows.length === 0 && <p className="cp-empty cp-muted">No reports match in this area.</p>}
      <ul>
        {rows.map((p) => (
          <li key={p.id}>
            <button className={`cp-list__row ${p.id === selectedId ? "is-selected" : ""}`} onClick={() => onSelect(p)}>
              <span className="cp-list__icon" style={{ background: STATUS_META[p.status].color }} dangerouslySetInnerHTML={{ __html: categoryIconSvg(p.category, 15) }} />
              <span className="cp-list__text">
                <strong>{CATEGORY_LABEL[p.category]}</strong>
                <small>
                  {STATUS_META[p.status].label} · {relativeTime(p.createdAt)}
                </small>
              </span>
              <span className="cp-sev" data-sev={p.severity}>
                {SEVERITY_META[p.severity].label}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
