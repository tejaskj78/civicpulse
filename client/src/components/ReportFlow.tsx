/**
 * "Report an issue": 1) move the map so the centre pin sits on the problem
 * (or use GPS), 2) fill in the form (address pre-filled from OpenStreetMap),
 * 3) optional photo, 4) submit. Works with either map engine because it only
 * reads the map's centre.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createIssue, reverseGeocode, uploadPhoto } from "../api/client";
import type { LatLng, MapEngine } from "../maps/engine";
import { CATEGORY_LABEL, SEVERITY_META, categoryIconSvg } from "../maps/markerStyles";
import { CATEGORIES, SEVERITIES, type Category, type IssuePreview, type Severity } from "../types";
import { Icon } from "./Icon";

const TITLE_HINT: Record<Category, string> = {
  POTHOLE: "Pothole on the road",
  GARBAGE: "Garbage not collected",
  WATER_LEAKAGE: "Water leaking from pipe",
  STREETLIGHT: "Streetlight not working",
  DRAINAGE: "Blocked or overflowing drain",
  TRAFFIC_SIGNAL: "Traffic signal not working",
  PUBLIC_INFRASTRUCTURE: "Damaged public infrastructure",
  OTHER: "",
};

interface Props {
  engine: MapEngine;
  onCancel(): void;
  onSubmitted(issue: IssuePreview): void;
}

export function ReportFlow({ engine, onCancel, onSubmitted }: Props) {
  const [step, setStep] = useState<"pick" | "form">("pick");
  const [where, setWhere] = useState<LatLng | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [severity, setSeverity] = useState<Severity>("MEDIUM");
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  function confirmLocation() {
    const c = engine.getCamera();
    if (!c) return;
    setWhere(c.center);
    setStep("form");
    setLookingUp(true);
    const ctrl = new AbortController();
    void reverseGeocode(c.center.lat, c.center.lng, ctrl.signal).then((a) => {
      setLookingUp(false);
      setAddress((cur) => cur || a || "");
    });
  }

  function useMyLocation() {
    if (!("geolocation" in navigator)) return setError("Your browser doesn't support location.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        engine.showMyLocation(here);
        engine.panTo(here, 17);
      },
      () => {
        setLocating(false);
        setError("Couldn't get your location. Move the map by hand instead.");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  function pickCategory(c: Category) {
    setCategory(c);
    if (!titleTouched) setTitle(TITLE_HINT[c]);
  }

  function onPhoto(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setError("Please choose a JPG, PNG or WebP photo.");
    if (file.size > 5 * 1024 * 1024) return setError("That photo is larger than 5 MB.");
    setPhoto(file);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!where || !category) return setError("Choose what kind of problem it is.");
    if (title.trim().length < 3) return setError("Give the report a short title (at least 3 characters).");
    if (!description.trim()) return setError("Describe the problem.");
    if (!address.trim()) return setError("Add the address or a nearby landmark.");
    setBusy(true);
    setError(null);
    try {
      const photoUrl = photo ? await uploadPhoto(photo) : undefined;
      const { issue } = await createIssue({
        title: title.trim(),
        description: description.trim(),
        category,
        severity,
        latitude: where.lat,
        longitude: where.lng,
        address: address.trim(),
        photoUrl,
      });
      onSubmitted(issue);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't submit the report.");
      setBusy(false);
    }
  }

  if (step === "pick") {
    return (
      <>
        <div className="cp-picker-pin" aria-hidden="true">
          <Icon name="pin" size={40} />
        </div>
        <div className="cp-card cp-picker-bar" role="dialog" aria-label="Choose the location">
          <div>
            <strong>Where is the problem?</strong>
            <p className="cp-muted">Drag the map so the pin sits exactly on it.</p>
          </div>
          <div className="cp-row cp-picker-bar__actions">
            <button className="cp-btn cp-btn--ghost" onClick={useMyLocation} disabled={locating}>
              {locating ? <span className="cp-spinner" /> : <Icon name="locate" size={16} />} My location
            </button>
            <button className="cp-btn cp-btn--ghost" onClick={onCancel}>
              Cancel
            </button>
            <button className="cp-btn cp-btn--primary cp-btn--auto" onClick={confirmLocation}>
              <Icon name="check" size={16} /> Use this spot
            </button>
          </div>
          {error && <p className="cp-form-error">{error}</p>}
        </div>
      </>
    );
  }

  return (
    <aside className="cp-card cp-issue cp-report-form" aria-label="Report an issue">
      <form className="cp-issue__body" onSubmit={submit} noValidate>
        <div className="cp-row cp-report-form__head">
          <button type="button" className="cp-icon-btn" aria-label="Change location" onClick={() => setStep("pick")}>
            <Icon name="arrowLeft" />
          </button>
          <h2>Report an issue</h2>
        </div>

        <fieldset className="cp-fieldset">
          <legend>What's the problem?</legend>
          <div className="cp-chips">
            {CATEGORIES.map((c) => (
              <button type="button" key={c} className="cp-chip" aria-pressed={category === c} onClick={() => pickCategory(c)}>
                <span className="cp-chip__icon" dangerouslySetInnerHTML={{ __html: categoryIconSvg(c, 14) }} />
                {CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="cp-fieldset">
          <legend>How serious is it?</legend>
          <div className="cp-segmented" role="radiogroup" aria-label="Severity">
            {SEVERITIES.map((s) => (
              <button type="button" key={s} role="radio" aria-checked={severity === s} onClick={() => setSeverity(s)}>
                {SEVERITY_META[s].label}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="cp-field">
          <span>Title</span>
          <input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleTouched(true);
            }}
            maxLength={120}
            required
            placeholder="e.g. Deep pothole near the bus stop"
          />
        </label>
        <label className="cp-field">
          <span>Description</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={4} required placeholder="What's wrong, how big is it, since when?" />
        </label>
        <label className="cp-field">
          <span>Address or landmark {lookingUp && <span className="cp-spinner cp-spinner--sm" aria-label="Looking up address" />}</span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} required placeholder="Street, area, nearby landmark" />
          {where && (
            <small className="cp-muted">
              Pinned at {where.lat.toFixed(5)}, {where.lng.toFixed(5)}
            </small>
          )}
        </label>

        <div className="cp-field">
          <span>Photo (optional)</span>
          {preview ? (
            <div className="cp-photo-preview">
              <img src={preview} alt="Selected photo" />
              <button type="button" className="cp-icon-btn" aria-label="Remove photo" onClick={() => setPhoto(null)}>
                <Icon name="x" />
              </button>
            </div>
          ) : (
            <button type="button" className="cp-btn cp-btn--ghost cp-photo-pick" onClick={() => fileRef.current?.click()}>
              <Icon name="camera" size={18} /> Add a photo
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
        </div>

        {error && (
          <p className="cp-form-error" role="alert">
            <Icon name="alert" size={16} /> {error}
          </p>
        )}
        <div className="cp-row cp-report-form__actions">
          <button type="button" className="cp-btn cp-btn--ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="cp-btn cp-btn--primary cp-btn--auto" disabled={busy}>
            {busy ? <span className="cp-spinner" /> : <Icon name="megaphone" size={16} />} Submit report
          </button>
        </div>
      </form>
    </aside>
  );
}
