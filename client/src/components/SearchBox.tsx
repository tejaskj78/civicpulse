/**
 * Location search box. The provider comes from the map engine: Google Places
 * API (New) with session tokens, or Photon (OpenStreetMap). Debounced, needs
 * ≥3 characters, stale responses are dropped, and only real results are shown.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { MapEngine, PlaceSuggestion } from "../maps/engine";
import { Icon } from "./Icon";

export function SearchBox({ engine }: { engine: MapEngine | null }) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const skipNext = useRef(false);
  const listId = useId();

  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const q = query.trim();
    if (q.length < 3 || !engine) {
      setItems([]);
      if (!q) engine?.search.reset();
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      const mine = ++seq.current;
      setBusy(true);
      try {
        const results = await engine.search.suggest(q, ctrl.signal);
        if (mine !== seq.current) return;
        setItems(results);
        setActive(-1);
        setOpen(true);
        setError(null);
      } catch (err) {
        if (mine === seq.current && !ctrl.signal.aborted) {
          setError("Search is unavailable right now.");
          setOpen(true);
        }
      } finally {
        if (mine === seq.current) setBusy(false);
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, engine]);

  async function select(item: PlaceSuggestion) {
    if (!engine) return;
    setOpen(false);
    setBusy(true);
    try {
      const name = await engine.search.go(item);
      skipNext.current = true;
      setQuery(name);
      setItems([]);
    } catch {
      setError("Couldn't open that place.");
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || !items.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      void select(items[Math.max(0, active)]!);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="cp-search">
      <Icon name="search" />
      <input
        type="search"
        role="combobox"
        aria-label="Search for a city, area or street"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        placeholder="Search city, area or street"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => items.length && setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        autoComplete="off"
      />
      {busy && <span className="cp-spinner" aria-label="Searching" />}
      {query && !busy && (
        <button
          className="cp-icon-btn cp-search__clear"
          aria-label="Clear search"
          onClick={() => {
            setQuery("");
            setItems([]);
          }}
        >
          <Icon name="x" />
        </button>
      )}
      {open && (items.length > 0 || error) && (
        <ul className="cp-search__list" id={listId} role="listbox">
          {error && <li className="cp-search__error">{error}</li>}
          {items.map((it, i) => (
            <li
              key={it.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void select(it)}
            >
              <Icon name="pin" />
              <span>
                <strong>{it.main}</strong>
                {it.secondary && <small>{it.secondary}</small>}
              </span>
            </li>
          ))}
          {items.length > 0 && engine && <li className="cp-search__attrib">{engine.search.attribution}</li>}
        </ul>
      )}
    </div>
  );
}
