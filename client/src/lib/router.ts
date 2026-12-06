/** Minimal hash router: #/map, #/reports, #/reports/<id>, #/analytics, #/settings, #/login */
import { useEffect, useState } from "react";

export interface Route {
  page: "map" | "reports" | "report" | "analytics" | "settings" | "login" | "report-new";
  id?: string;
  params: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(query);
  switch (parts[0]) {
    case "reports":
      return parts[1] ? { page: "report", id: parts[1], params } : { page: "reports", params };
    case "analytics":
      return { page: "analytics", params };
    case "settings":
      return { page: "settings", params };
    case "login":
      return { page: "login", params };
    case "report-new":
      return { page: "report-new", params };
    default:
      return { page: "map", params };
  }
}

export function navigate(to: string): void {
  window.location.hash = to.startsWith("#") ? to : `#${to}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}
