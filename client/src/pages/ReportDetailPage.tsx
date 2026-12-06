import { useEffect, useState } from "react";
import { fetchDepartments, fetchIssue, invalidatePreview, updateIssue } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { CategoryLabel, SeverityTag, StatusPill, dateTimeFmt } from "../components/Badges";
import { Icon } from "../components/Icon";
import { SEVERITY_META, STATUS_META, categoryIconSvg } from "../maps/markerStyles";
import { SEVERITIES, STATUSES, type Department, type IssueDetail, type Severity, type Status } from "../types";

export function ReportDetailPage({ id }: { id: string }) {
  const auth = useAuth();
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [draft, setDraft] = useState<{ status: Status; departmentId: string; severity: Severity } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchIssue(id, ctrl.signal)
      .then(({ issue }) => {
        setIssue(issue);
        setDraft({ status: issue.status, departmentId: issue.department?.id ?? "", severity: issue.severity });
      })
      .catch((err: unknown) => !ctrl.signal.aborted && setError(err instanceof Error && "status" in err && err.status === 404 ? "This report doesn't exist." : "Couldn't load this report."));
    return () => ctrl.abort();
  }, [id]);

  useEffect(() => {
    if (!auth.isOfficial) return;
    const ctrl = new AbortController();
    fetchDepartments(ctrl.signal).then(setDepartments).catch(() => {});
    return () => ctrl.abort();
  }, [auth.isOfficial]);

  async function save() {
    if (!issue || !draft) return;
    setSaving(true);
    setSaved(false);
    try {
      await updateIssue(issue.id, { status: draft.status, departmentId: draft.departmentId || null, severity: draft.severity });
      const { issue: fresh } = await fetchIssue(issue.id);
      invalidatePreview(issue.id);
      setIssue(fresh);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  if (error && !issue) {
    return (
      <main className="cp-page">
        <a className="cp-back" href="#/reports">
          <Icon name="arrowLeft" size={16} /> All reports
        </a>
        <div className="cp-card cp-empty">
          <Icon name="alert" />
          <strong>{error}</strong>
        </div>
      </main>
    );
  }
  if (!issue || !draft) {
    return (
      <main className="cp-page">
        <div className="cp-skel cp-skel--block" />
      </main>
    );
  }

  const dirty = draft.status !== issue.status || draft.departmentId !== (issue.department?.id ?? "") || draft.severity !== issue.severity;

  return (
    <main className="cp-page cp-detail">
      <a className="cp-back" href="#/reports">
        <Icon name="arrowLeft" size={16} /> All reports
      </a>
      <div className="cp-detail__grid">
        <article className="cp-card cp-detail__main">
          <div className="cp-issue__photo cp-detail__photo">
            {issue.photoUrl && !imgFailed ? (
              <img src={issue.photoUrl} alt={`Photo of ${issue.title}`} onError={() => setImgFailed(true)} />
            ) : (
              <div className="cp-issue__nophoto" dangerouslySetInnerHTML={{ __html: categoryIconSvg(issue.category, 48) }} role="img" aria-label="No photo provided" />
            )}
          </div>
          <div className="cp-detail__body">
            <div className="cp-row cp-wrap">
              <StatusPill status={issue.status} />
              <CategoryLabel category={issue.category} />
              <SeverityTag severity={issue.severity} />
            </div>
            <h1>{issue.title}</h1>
            <p className="cp-detail__desc">{issue.description}</p>
            <dl className="cp-issue__facts">
              <div>
                <dt>
                  <Icon name="pin" size={15} /> Address
                </dt>
                <dd>{issue.address}</dd>
              </div>
              <div>
                <dt>
                  <Icon name="calendar" size={15} /> Reported
                </dt>
                <dd>{dateTimeFmt.format(new Date(issue.createdAt))}</dd>
              </div>
              {issue.resolvedAt && (
                <div>
                  <dt>
                    <Icon name="check" size={15} /> Resolved
                  </dt>
                  <dd>{dateTimeFmt.format(new Date(issue.resolvedAt))}</dd>
                </div>
              )}
              <div>
                <dt>
                  <Icon name="building" size={15} /> Department
                </dt>
                <dd>{issue.department?.name ?? "Not assigned yet"}</dd>
              </div>
              <div>
                <dt>
                  <Icon name="heart" size={15} /> Community support
                </dt>
                <dd>{issue.supportCount.toLocaleString()}</dd>
              </div>
            </dl>
            <a className="cp-btn cp-btn--ghost cp-btn--auto" href={`#/map?issue=${encodeURIComponent(issue.id)}`}>
              <Icon name="map" size={16} /> View on map
            </a>
          </div>
        </article>

        {auth.isOfficial && (
          <aside className="cp-card cp-detail__side" aria-label="Manage report">
            <h2>Manage</h2>
            <label className="cp-field">
              <span>Status</span>
              <select className="cp-select" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Status })}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="cp-field">
              <span>Department</span>
              <select className="cp-select" value={draft.departmentId} onChange={(e) => setDraft({ ...draft, departmentId: e.target.value })}>
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="cp-field">
              <span>Severity</span>
              <select className="cp-select" value={draft.severity} onChange={(e) => setDraft({ ...draft, severity: e.target.value as Severity })}>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_META[s].label}
                  </option>
                ))}
              </select>
            </label>
            {error && <p className="cp-form-error">{error}</p>}
            <button className="cp-btn cp-btn--primary" disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? <span className="cp-spinner" /> : "Save changes"}
            </button>
            {saved && !dirty && (
              <p className="cp-success" role="status">
                <Icon name="check" size={16} /> Saved. The map updates live.
              </p>
            )}
          </aside>
        )}
      </div>
    </main>
  );
}
