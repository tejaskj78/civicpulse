import { useEffect, useState } from "react";
import { fetchPreview } from "../api/client";
import { CATEGORY_LABEL, SEVERITY_META, STATUS_META, categoryIconSvg } from "../maps/markerStyles";
import type { IssuePreview } from "../types";
import { Icon } from "./Icon";

const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

interface Props {
  id: string;
  /** Bumped when a realtime update arrives for this issue → refetch. */
  rev: number;
  onClose(): void;
}

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; issue: IssuePreview };

export function IssuePanel({ id, rev, onClose }: Props) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [expanded, setExpanded] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoad((l) => (l.state === "ready" && l.issue.id === id ? l : { state: "loading" }));
    setImgFailed(false);
    fetchPreview(id, ctrl.signal, rev > 0)
      .then((issue) => setLoad({ state: "ready", issue }))
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setLoad({ state: "error", message: err instanceof Error ? err.message : "Failed to load" });
      });
    return () => ctrl.abort();
  }, [id, rev]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside className={`cp-card cp-issue ${expanded ? "is-expanded" : ""}`} aria-label="Issue details" aria-busy={load.state === "loading"}>
      <button className="cp-issue__handle" aria-label={expanded ? "Collapse details" : "Expand details"} onClick={() => setExpanded((e) => !e)} />
      <button className="cp-icon-btn cp-issue__close" aria-label="Close details" onClick={onClose}>
        <Icon name="x" />
      </button>

      {load.state === "loading" && (
        <div className="cp-issue__body">
          <div className="cp-skel cp-skel--photo" />
          <div className="cp-skel cp-skel--line" style={{ width: "70%" }} />
          <div className="cp-skel cp-skel--line" style={{ width: "40%" }} />
          <div className="cp-skel cp-skel--block" />
        </div>
      )}

      {load.state === "error" && (
        <div className="cp-issue__body cp-empty">
          <Icon name="alert" />
          <p>Couldn't load this report.</p>
          <small className="cp-muted">{load.message}</small>
        </div>
      )}

      {load.state === "ready" && (
        <div className="cp-issue__body">
          <div className="cp-issue__photo">
            {load.issue.photoUrl && !imgFailed ? (
              <img src={load.issue.photoUrl} alt={`Photo of ${load.issue.title}`} loading="lazy" onError={() => setImgFailed(true)} />
            ) : (
              <div className="cp-issue__nophoto" dangerouslySetInnerHTML={{ __html: categoryIconSvg(load.issue.category, 40) }} aria-label="No photo provided" role="img" />
            )}
            <span className="cp-pill cp-issue__status" style={{ ["--pill" as string]: STATUS_META[load.issue.status].color }}>
              <span className="cp-dot" /> {STATUS_META[load.issue.status].label}
            </span>
          </div>

          <div className="cp-issue__meta">
            <span className="cp-issue__cat">
              <span dangerouslySetInnerHTML={{ __html: categoryIconSvg(load.issue.category, 14) }} />
              {CATEGORY_LABEL[load.issue.category]}
            </span>
            <span className="cp-sev" data-sev={load.issue.severity}>
              {SEVERITY_META[load.issue.severity].label} severity
            </span>
          </div>

          <h2 className="cp-issue__title">{load.issue.title}</h2>
          <p className="cp-issue__desc">{load.issue.description}</p>

          <dl className="cp-issue__facts">
            <div>
              <dt>
                <Icon name="pin" size={15} /> Address
              </dt>
              <dd>{load.issue.address}</dd>
            </div>
            <div>
              <dt>
                <Icon name="calendar" size={15} /> Reported
              </dt>
              <dd>
                <time dateTime={load.issue.createdAt}>{dateFmt.format(new Date(load.issue.createdAt))}</time>
              </dd>
            </div>
            <div>
              <dt>
                <Icon name="building" size={15} /> Department
              </dt>
              <dd>{load.issue.department?.name ?? "Not assigned yet"}</dd>
            </div>
            <div>
              <dt>
                <Icon name="heart" size={15} /> Community support
              </dt>
              <dd>{load.issue.supportCount.toLocaleString()}</dd>
            </div>
          </dl>

          <a className="cp-btn cp-btn--primary" href={`#/reports/${encodeURIComponent(load.issue.id)}`}>
            View full complaint <Icon name="external" size={16} />
          </a>
        </div>
      )}
    </aside>
  );
}
