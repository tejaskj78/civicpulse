import { CATEGORY_LABEL, SEVERITY_META, STATUS_META, categoryIconSvg } from "../maps/markerStyles";
import { EMPTY_FILTERS, activeFilterCount } from "../lib/filters";
import { CATEGORIES, SEVERITIES, STATUSES, type DatePreset, type Department, type Filters } from "../types";
import { Icon } from "./Icon";

const DATE_OPTIONS: { value: DatePreset; label: string }[] = [
  { value: "all", label: "Any time" },
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
];

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

interface Props {
  filters: Filters;
  onChange(f: Filters): void;
  departments: Department[];
  resultCount: number | null;
  loading: boolean;
  onClose(): void;
}

export function FilterPanel({ filters, onChange, departments, resultCount, loading, onClose }: Props) {
  const active = activeFilterCount(filters);
  return (
    <section className="cp-card cp-filters" aria-label="Map filters">
      <header className="cp-filters__head">
        <div>
          <h2>Filters</h2>
          <p className="cp-muted" aria-live="polite">
            {loading ? "Updating…" : resultCount === null ? "—" : `${resultCount.toLocaleString()} reports in view`}
          </p>
        </div>
        <div className="cp-row">
          {active > 0 && (
            <button className="cp-link" onClick={() => onChange(EMPTY_FILTERS)}>
              Clear all
            </button>
          )}
          <button className="cp-icon-btn" aria-label="Close filters" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
      </header>

      <fieldset>
        <legend>Category</legend>
        <div className="cp-chips">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              className="cp-chip"
              aria-pressed={filters.categories.includes(c)}
              onClick={() => onChange({ ...filters, categories: toggle(filters.categories, c) })}
            >
              <span className="cp-chip__icon" dangerouslySetInnerHTML={{ __html: categoryIconSvg(c, 14) }} />
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Status</legend>
        <div className="cp-chips">
          {STATUSES.map((s) => (
            <button
              key={s}
              className="cp-chip"
              aria-pressed={filters.statuses.includes(s)}
              onClick={() => onChange({ ...filters, statuses: toggle(filters.statuses, s) })}
            >
              <span className="cp-dot" style={{ background: STATUS_META[s].color }} />
              {STATUS_META[s].label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Severity</legend>
        <div className="cp-chips">
          {SEVERITIES.map((s) => (
            <button
              key={s}
              className="cp-chip"
              data-sev={s}
              aria-pressed={filters.severities.includes(s)}
              onClick={() => onChange({ ...filters, severities: toggle(filters.severities, s) })}
            >
              {SEVERITY_META[s].label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Reported</legend>
        <div className="cp-segmented" role="radiogroup" aria-label="Date reported">
          {DATE_OPTIONS.map((o) => (
            <button key={o.value} role="radio" aria-checked={filters.date === o.value} onClick={() => onChange({ ...filters, date: o.value })}>
              {o.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Department</legend>
        <select
          className="cp-select"
          value={filters.departmentId ?? ""}
          onChange={(e) => onChange({ ...filters, departmentId: e.target.value || null })}
          aria-label="Department"
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </fieldset>
    </section>
  );
}

/** Removable chips for active filters, shown under the search bar. */
export function ActiveFilters({ filters, onChange, departments }: { filters: Filters; onChange(f: Filters): void; departments: Department[] }) {
  const chips: { key: string; label: string; remove(): Filters }[] = [
    ...filters.categories.map((c) => ({ key: `c-${c}`, label: CATEGORY_LABEL[c], remove: () => ({ ...filters, categories: filters.categories.filter((x) => x !== c) }) })),
    ...filters.statuses.map((s) => ({ key: `s-${s}`, label: STATUS_META[s].label, remove: () => ({ ...filters, statuses: filters.statuses.filter((x) => x !== s) }) })),
    ...filters.severities.map((s) => ({ key: `v-${s}`, label: `${SEVERITY_META[s].label} severity`, remove: () => ({ ...filters, severities: filters.severities.filter((x) => x !== s) }) })),
  ];
  if (filters.departmentId) {
    const name = departments.find((d) => d.id === filters.departmentId)?.name ?? "Department";
    chips.push({ key: "dept", label: name, remove: () => ({ ...filters, departmentId: null }) });
  }
  if (filters.date !== "all") {
    chips.push({ key: "date", label: `Last ${DATE_OPTIONS.find((o) => o.value === filters.date)?.label}`, remove: () => ({ ...filters, date: "all" }) });
  }
  if (!chips.length) return null;
  return (
    <div className="cp-active-filters" aria-label="Active filters">
      {chips.map((c) => (
        <button key={c.key} className="cp-chip cp-chip--active" onClick={() => onChange(c.remove())} aria-label={`Remove filter ${c.label}`}>
          {c.label}
          <Icon name="x" size={14} />
        </button>
      ))}
    </div>
  );
}
