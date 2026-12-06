import { useEffect, useState } from "react";
import { fetchUsers, setUserRole } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { dateFmt } from "../components/Badges";
import { Icon } from "../components/Icon";
import { config } from "../config";
import { usePrefs } from "../lib/prefs";
import { navigate } from "../lib/router";
import type { DisplayMode, Role, User } from "../types";

const ROLE_LABEL: Record<Role, string> = { CITIZEN: "Citizen", OFFICIAL: "Official", ADMIN: "Admin" };

function readMapCamera(): { lat: number; lng: number; zoom: number } | null {
  try {
    const raw = sessionStorage.getItem("civicpulse.camera");
    return raw ? (JSON.parse(raw) as { lat: number; lng: number; zoom: number }) : null;
  } catch {
    return null;
  }
}

function UsersAdmin({ me }: { me: User }) {
  const [users, setUsers] = useState<(User & { reports: number })[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchUsers()
      .then((r) => setUsers(r.users))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Couldn't load accounts."));
  }, []);

  async function change(id: string, role: Role) {
    setError(null);
    try {
      const { user } = await setUserRole(id, role);
      setUsers((list) => list?.map((u) => (u.id === id ? { ...u, role: user.role } : u)) ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the role.");
    }
  }

  return (
    <section className="cp-card cp-settings__section">
      <h2>People and roles</h2>
      <p className="cp-muted">Officials can change a report's status, department and severity. Admins can also manage roles.</p>
      {error && <p className="cp-form-error">{error}</p>}
      {!users ? (
        <div className="cp-skel cp-skel--line" />
      ) : (
        <div className="cp-table-wrap">
          <table className="cp-table">
            <thead>
              <tr>
                <th>Name</th>
                <th className="cp-hide-sm">Email</th>
                <th>Reports</th>
                <th className="cp-hide-sm">Joined</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.name} {u.id === me.id && <span className="cp-muted">(you)</span>}
                  </td>
                  <td className="cp-hide-sm">{u.email}</td>
                  <td>{u.reports}</td>
                  <td className="cp-hide-sm">{dateFmt.format(new Date(u.createdAt))}</td>
                  <td>
                    <select className="cp-select cp-select--sm" value={u.role} disabled={u.id === me.id} onChange={(e) => void change(u.id, e.target.value as Role)} aria-label={`Role of ${u.name}`}>
                      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function SettingsPage() {
  const auth = useAuth();
  const [prefs, setPrefs] = usePrefs();
  const [homeSaved, setHomeSaved] = useState(false);
  const googleConfigured = !!config.googleMapsApiKey && !!config.mapId && config.mapProvider !== "osm";

  function saveHome() {
    const cam = readMapCamera();
    if (!cam) return;
    setPrefs({ home: cam });
    setHomeSaved(true);
  }

  return (
    <main className="cp-page cp-settings">
      <header className="cp-page__head">
        <div>
          <h1>Settings</h1>
          <p className="cp-muted">Your account and how the map behaves on this device.</p>
        </div>
      </header>

      <section className="cp-card cp-settings__section">
        <h2>Account</h2>
        {auth.user ? (
          <div className="cp-account">
            <span className="cp-avatar cp-avatar--lg">{auth.user.name.slice(0, 1).toUpperCase()}</span>
            <div>
              <strong>{auth.user.name}</strong>
              <span className="cp-muted">{auth.user.email}</span>
              <span className="cp-role" data-role={auth.user.role}>
                {ROLE_LABEL[auth.user.role]}
              </span>
            </div>
            <button
              className="cp-btn cp-btn--ghost cp-btn--auto"
              onClick={() => {
                auth.logout();
                navigate("#/map");
              }}
            >
              <Icon name="logout" size={16} /> Sign out
            </button>
          </div>
        ) : (
          <div className="cp-account">
            <p className="cp-muted">Sign in to report issues and track your reports.</p>
            <a className="cp-btn cp-btn--primary cp-btn--auto" href="#/login?next=settings">
              Sign in or create account
            </a>
          </div>
        )}
      </section>

      <section className="cp-card cp-settings__section">
        <h2>Map</h2>
        <div className="cp-setting">
          <div>
            <strong>Map provider</strong>
            <span className="cp-muted">
              {googleConfigured
                ? "Google Maps (a key is configured). If it fails to load, the free OpenStreetMap is used."
                : "OpenStreetMap (free, no key needed). To use Google Maps, add a key and Map ID to client\\.env.local, as described in docs/GOOGLE_CLOUD_SETUP.md."}
            </span>
          </div>
          <span className="cp-role">{googleConfigured ? "Google" : "OpenStreetMap"}</span>
        </div>
        <div className="cp-setting">
          <div>
            <strong>Default view</strong>
            <span className="cp-muted">How reports are drawn when the map opens.</span>
          </div>
          <div className="cp-segmented" role="radiogroup" aria-label="Default view">
            {(["markers", "clusters", "heatmap"] as DisplayMode[]).map((m) => (
              <button key={m} role="radio" aria-checked={prefs.defaultMode === m} onClick={() => setPrefs({ defaultMode: m })}>
                {m === "markers" ? "Pins" : m === "clusters" ? "Clusters" : "Heatmap"}
              </button>
            ))}
          </div>
        </div>
        <div className="cp-setting">
          <div>
            <strong>Map style</strong>
            <span className="cp-muted">Street map or satellite imagery.</span>
          </div>
          <div className="cp-segmented" role="radiogroup" aria-label="Map style">
            <button role="radio" aria-checked={prefs.mapType === "roadmap"} onClick={() => setPrefs({ mapType: "roadmap" })}>
              Street
            </button>
            <button role="radio" aria-checked={prefs.mapType === "hybrid"} onClick={() => setPrefs({ mapType: "hybrid" })}>
              Satellite
            </button>
          </div>
        </div>
        <div className="cp-setting">
          <div>
            <strong>Home area</strong>
            <span className="cp-muted">
              {prefs.home ? `Set to ${prefs.home.lat.toFixed(3)}, ${prefs.home.lng.toFixed(3)} (zoom ${prefs.home.zoom.toFixed(0)}).` : "Bengaluru (default)."} The map opens here and the home button returns here.
            </span>
            {homeSaved && (
              <span className="cp-success">
                <Icon name="check" size={14} /> Saved
              </span>
            )}
          </div>
          <div className="cp-row cp-wrap">
            <button className="cp-btn cp-btn--ghost cp-btn--auto" onClick={saveHome} disabled={!readMapCamera()} title={readMapCamera() ? undefined : "Open the map first"}>
              Use current map view
            </button>
            {prefs.home && (
              <button className="cp-btn cp-btn--ghost cp-btn--auto" onClick={() => setPrefs({ home: null })}>
                Reset
              </button>
            )}
          </div>
        </div>
        <div className="cp-setting">
          <div>
            <strong>Live updates</strong>
            <span className="cp-muted">Show new reports and status changes on the map instantly.</span>
          </div>
          <label className="cp-switch">
            <input type="checkbox" checked={prefs.liveUpdates} onChange={(e) => setPrefs({ liveUpdates: e.target.checked })} />
            <span aria-hidden="true" />
            <span className="cp-sr">Live updates</span>
          </label>
        </div>
      </section>

      {auth.isAdmin && auth.user && <UsersAdmin me={auth.user} />}
    </main>
  );
}
