import { CATEGORY_LABEL, SEVERITY_META, STATUS_META, categoryIconSvg } from "../maps/markerStyles";
import type { Category, Severity, Status } from "../types";

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className="cp-pill" style={{ ["--pill" as string]: STATUS_META[status].color }}>
      <span className="cp-dot" /> {STATUS_META[status].label}
    </span>
  );
}

export function SeverityTag({ severity }: { severity: Severity }) {
  return (
    <span className="cp-sev" data-sev={severity}>
      {SEVERITY_META[severity].label}
    </span>
  );
}

export function CategoryLabel({ category }: { category: Category }) {
  return (
    <span className="cp-cat">
      <span className="cp-cat__icon" dangerouslySetInnerHTML={{ __html: categoryIconSvg(category, 15) }} />
      {CATEGORY_LABEL[category]}
    </span>
  );
}

export const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
export const dateTimeFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
