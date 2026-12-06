/** Horizontal bar list: label, thin bar (rounded data end), value. Sorted by the caller. */
export interface BarItem {
  key: string;
  label: React.ReactNode;
  value: number;
  color?: string;
  title?: string;
}

export function BarList({ items, color = "var(--cp-series-1)", total }: { items: BarItem[]; color?: string; total?: number }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const sum = total ?? items.reduce((s, i) => s + i.value, 0);
  return (
    <ul className="cp-bars">
      {items.map((i) => {
        const pct = sum ? Math.round((i.value / sum) * 100) : 0;
        return (
          <li key={i.key} title={i.title ?? `${i.value} (${pct}%)`} tabIndex={0}>
            <span className="cp-bars__label">{i.label}</span>
            <span className="cp-bars__track">
              <span className="cp-bars__bar" style={{ width: `${(i.value / max) * 100}%`, background: i.color ?? color }} />
            </span>
            <span className="cp-bars__value">
              {i.value.toLocaleString()} <small className="cp-muted">{pct}%</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
