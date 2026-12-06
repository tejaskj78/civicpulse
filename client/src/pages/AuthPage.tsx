import { useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthContext";
import { Icon } from "../components/Icon";
import { navigate } from "../lib/router";

function destination(next: string | null): string {
  if (next === "report") return "#/report-new";
  if (next && /^[a-z/-]+$/i.test(next)) return `#/${next.replace(/^\/+/, "")}`; // only internal pages
  return "#/map";
}

export function AuthPage({ next }: { next: string | null }) {
  const auth = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (auth.user) {
    return (
      <main className="cp-page cp-auth">
        <div className="cp-card cp-auth__card">
          <h1>You're signed in</h1>
          <p className="cp-muted">
            {auth.user.name} · {auth.user.email}
          </p>
          <a className="cp-btn cp-btn--primary" href={destination(next)}>
            Continue
          </a>
        </div>
      </main>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") await auth.login(email, password);
      else await auth.register(name, email, password);
      navigate(destination(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="cp-page cp-auth">
      <form className="cp-card cp-auth__card" onSubmit={submit} noValidate={false}>
        <div className="cp-logo cp-logo--lg" aria-hidden="true">
          <span>C</span>
        </div>
        <h1>{mode === "login" ? "Sign in to CivicPulse" : "Create your account"}</h1>
        <p className="cp-muted">{next === "report" ? "Sign in to report an issue in your area." : "Report civic issues and follow them until they're fixed."}</p>

        <div className="cp-segmented cp-auth__tabs" role="tablist">
          <button type="button" role="tab" aria-checked={mode === "login"} aria-selected={mode === "login"} onClick={() => setMode("login")}>
            Sign in
          </button>
          <button type="button" role="tab" aria-checked={mode === "register"} aria-selected={mode === "register"} onClick={() => setMode("register")}>
            Create account
          </button>
        </div>

        {mode === "register" && (
          <label className="cp-field">
            <span>Full name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} autoComplete="name" />
          </label>
        )}
        <label className="cp-field">
          <span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        <label className="cp-field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={mode === "register" ? 8 : 1}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
          />
          {mode === "register" && <small className="cp-muted">At least 8 characters.</small>}
        </label>

        {error && (
          <p className="cp-form-error" role="alert">
            <Icon name="alert" size={16} /> {error}
          </p>
        )}
        <button className="cp-btn cp-btn--primary" type="submit" disabled={busy}>
          {busy ? <span className="cp-spinner" /> : mode === "login" ? "Sign in" : "Create account"}
        </button>
        {mode === "register" && <p className="cp-muted cp-small">The first account on a new CivicPulse becomes its administrator.</p>}
      </form>
    </main>
  );
}
