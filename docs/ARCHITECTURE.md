# Architecture

## Data flow

```
 Google Map (vector, Map ID)
   │ idle event
   ▼
 useViewportIssues ── debounce 200 ms ── cache hit? ──yes──▶ render from cache
   │ no
   ▼ abort previous request
 GET /api/v1/issues/map  (bbox padded 25 % + snapped to a grid, zoom, filters)
   │
   ▼ server
 zod validation → split bbox at the date line → GROUP BY status (total + counts)
   ├─ total ≤ limit(zoom) → compact points  ──▶ IssueMarkerLayer (diff by id) ─▶ clusterer / pins
   └─ total > limit(zoom) → grid cells       ──▶ cell markers (click → zoom in)
                                              └▶ HeatmapOverlay (deck.gl, lazy)

 POST /issues, PATCH /issues/:id/status
   └▶ Socket.IO emit to tile room "geo:8:x:y" (+ world room)
        └▶ client folds the event into the cache → marker added or re-coloured in place
```

### Key decisions

| Decision | Why |
|---|---|
| Markers are managed imperatively (`IssueMarkerLayer`), never as React components | Thousands of React-reconciled markers are slow. The layer diffs by id: only new markers are created, only changed ones re-rendered, and removed ones are detached. |
| Pad 25 % + snap the requested bbox | Small pans and zooms are served from the cache. Nearby viewports produce identical URLs (browser-cacheable for 5 s). |
| Server chooses points vs grid aggregation from the real count | Zoomed-out views never ship 100k rows. The limit scales with zoom (500 / 1,500 / 3,000). |
| A points response is valid at *any* zoom inside its bbox | It is complete for that area, so zooming in needs no request. |
| Tile rooms (zoom-8 web-mercator tiles) for realtime | Each socket only gets events near its viewport. It works unchanged with the Redis adapter. Very large viewports join one `geo:world` room instead of thousands. |
| deck.gl heatmap | `google.maps.visualization.HeatmapLayer` was removed in Maps JS v3.65. deck.gl's `GoogleMapsOverlay` is the supported path, and it's lazy-loaded so it costs nothing until heatmap mode is opened. |
| B-tree `(latitude, longitude)` index, PostGIS optional | It measured fast enough at 100k rows (below) and needs no extension. See INTEGRATION.md for the PostGIS upgrade. |
| Hand-written Prisma migration SQL | Matches `prisma migrate` output and is exercised by the test suite, which builds its DB from these files. |

## Accounts, reporting and pages

| Endpoint | Who | Purpose |
|---|---|---|
| `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | anyone / signed in | scrypt-hashed passwords, JWT (12 h). The first account becomes ADMIN. `/me` returns a fresh token after a role change. |
| `GET /users`, `PATCH /users/:id/role` | admin | Make accounts citizen, official or admin. Admins can't demote themselves. |
| `POST /uploads` | signed in | Photo upload: JPG/PNG/WebP ≤ 5 MB, type sniffed from the file's bytes, random file name, served from `/uploads` with `default-src 'none'`. |
| `POST /issues` | signed in | New report. The department is auto-assigned from the category. |
| `GET /issues`, `GET /issues/:id` | anyone | Reports list (search, filters, sort, pages, `mine=1`) and detail. Public fields only. |
| `PATCH /issues/:id` | official/admin | Status, department, severity. Sets `resolvedAt`, emits a realtime update. |
| `GET /analytics/summary?days=` | anyone | Counts only: totals, by status/category/severity/department, daily reported/resolved, median time to resolve. |

The client is a small hash-routed app (`#/map`, `#/reports`, `#/reports/<id>`, `#/analytics`, `#/settings`, `#/login`, `#/report-new`) with an auth context. Map preferences live in `localStorage` per browser.

## Map engines

`client/src/maps/engine.ts` defines what the app needs from a map (view and bounds, idle events, camera moves, an issue layer, place search). There are two implementations:

| | Google (`maps/google/`) | OpenStreetMap (`maps/osm/`) |
|---|---|---|
| Map | Maps JS vector map, dark colour scheme | Leaflet + OpenStreetMap tiles, darkened with a CSS filter |
| Markers | `AdvancedMarkerElement` | Leaflet `divIcon`, using the same DOM as Google markers |
| Clusters | `@googlemaps/markerclusterer` | `leaflet.markercluster` 2.x |
| Heatmap | deck.gl `HeatmapLayer` | `leaflet.heat` 1.x |
| Satellite | Google hybrid | Esri World Imagery |
| Search | Places API (New), session tokens | Photon (komoot), search-as-you-type over OSM |
| Cost | Needs billing (free monthly allowance) | Free for light, attributed use |

`useMapEngine` picks Google when a key and Map ID are set and the API loads, and falls back to OpenStreetMap otherwise. That includes a rejected key, where it swaps in place at the same camera position. Both engines are lazy chunks, so a visitor only downloads one. For a high-traffic production deployment on OSM, use your own tile server or a paid tile plan, because the public OSM tile and Photon services are meant for light use.

## Measured performance

**API**: `npm run bench`, 100,000 synthetic reports concentrated in 12 Bengaluru neighbourhoods (a deliberately dense worst case). Local PostgreSQL 16, 30 runs per case.

| View | Mode | Matching reports | Rows returned | p50 | p95 |
|---|---|---:|---:|---:|---:|
| Street (z16) | points | 1,177 | 1,177 | 8.9 ms | 14.2 ms |
| Neighbourhood (z14) | aggregate | 13,023 | 120 cells | 15.1 ms | 18.5 ms |
| City (z11) | aggregate | 99,878 | 108 cells | 51.5 ms | 59.5 ms |
| State (z7) | aggregate | 100,000 | 1 cell | 50.3 ms | 64.1 ms |
| City + filters | aggregate | 5,014 | 84 cells | 7.6 ms | 8.3 ms |

The street-level payload is 221 KB raw and **51 KB gzipped**. Aggregated payloads are about 10 KB.

**Client**, measured in headless Chrome during the E2E run with the `?debug=1` HUD:
- About 1,500 pins rendered. Reconciling an update that changed one marker took **1–4 ms**.
- Eight rapid drags across eight different cities within ~150 ms produced exactly **1** API request (debounce). Superseded requests are aborted; the HUD counted them.

## Test results (as run while building)

- `client/e2e/app.mjs`: **11/11 passed** on an empty install through the real UI (sign-up, report with photo, live update in a second browser, Reports, official status change, Analytics, Settings and roles, sign-in errors, mobile tab bar, no JS errors).

- `server`: **44/44 passed** (vitest + supertest + socket.io-client, against real PostgreSQL 16).
- `client`: **24/24 passed** (vitest + jsdom).
- `client/e2e/osm.mjs`: **13/13 passed** on the real Leaflet engine (nothing mocked): clusters cover every loaded report, pins, preview, viewport loading, filters, live create and status re-colour, heatmap density, cluster zoom, zoom buttons and satellite, search failing gracefully offline, mobile sheet, and no JS errors. Tiles and Photon weren't reachable from the build environment.
- `client/e2e/run.mjs`: **14/14 passed**. These drive the real UI in Chrome against the real API, database and Socket.IO, covering all twelve scenarios from the brief: load, drag/zoom, marker coordinates, clusters, preview, viewport fetch, filters, live create, live status change, ~1,500-marker responsiveness, mobile bottom sheet, and API/Maps failure states. Also covered: list view and the heatmap fallback.
- TypeScript strict typecheck passes for both packages. `vite build` succeeds.

### What has NOT been verified

The build environment could not reach Google's servers, so:

1. **Rendering on real Google Maps** (tiles, the vector map, the real `AdvancedMarkerElement`, the dark colour scheme) was not seen. E2E tests used `client/e2e/mock-google-maps.js`, which implements the same API surface with real Mercator maths. Run `npm run dev` with your key and check visually.
2. **Places autocomplete** was not called for real. The code follows the current `AutocompleteSuggestion` / `AutocompleteSessionToken` / `toPlace().fetchFields()` API as typed in `@types/google.maps` 3.67.
3. **The deck.gl heatmap drawing** wasn't seen, because the mock has no `WebGLOverlayView`. The E2E test confirmed that deck.gl loads on demand and that a failure falls back to clusters with a notice.
4. **PostGIS** variant (docs only; no PostGIS was available).
5. **Mobile** was tested in a 390×844 Chrome viewport, not on a physical phone.
