# CivicPulse – Real-time City Issues Map

**Live demo: [civicpulse-jmh4.onrender.com](https://civicpulse-jmh4.onrender.com)**. It runs on a free server that sleeps when idle, so the first visit can take up to a minute to load.

A civic complaints platform with a live city map. Citizens sign up and report problems (potholes, garbage, water leaks, streetlights …) with a pin, description and photo. Officials track and resolve them, and everyone can follow progress on the map, the Reports list and the Analytics dashboard. Drag, zoom or search, and the map loads the reports for whatever area is on screen. New reports and status changes show up instantly over Socket.IO.

![Desktop – issue preview](docs/screenshots/desktop-preview.png)

> Screenshots come from the automated end-to-end run, which replaces Google Maps with a test mock, so there are no map tiles behind the markers. Everything else (markers, clusters, panels, filters, data) is the real app.

## Features

- **Accounts and roles.** Citizens sign up and report issues. The **first account becomes the admin** (on a hosted install, only the emails in `ADMIN_EMAILS` do), who can make other accounts **officials** in Settings. Officials change a report's status, department and severity. Passwords are hashed with scrypt, and sessions use JWT.
- **Report an issue.** Drag the map to put a pin on the problem (or use GPS), pick a category and severity, and add a description, an address (pre-filled from OpenStreetMap) and an optional photo (JPG/PNG/WebP up to 5 MB, type checked from the file's bytes). New reports are routed to a department automatically.
- **Pages.** Reports (searchable, filterable, paginated list with a detail page), Analytics (KPIs, reported-vs-resolved trend, by category, by status, per department, each with a table view) and Settings (account, map defaults, home area, live updates, and roles for admins).
- **No demo data.** A new install starts empty, with only the six departments. `npm run db:seed:demo` exists for test databases only, and `npm run db:remove-demo` cleans it out.
- **Works with no API key.** Without a Google key (or if Google fails to load), the app uses a free OpenStreetMap engine: Leaflet with OpenStreetMap tiles (darkened), Esri satellite imagery and Photon place search. Markers, clusters, heatmap, filters, preview and live updates are identical. With `VITE_GOOGLE_MAPS_API_KEY` + `VITE_GOOGLE_MAPS_MAP_ID` set, it uses Google Maps. You can force either with `VITE_MAP_PROVIDER=osm|google`.
- **Google Maps JS API:** vector map with a Map ID, `AdvancedMarkerElement` (no deprecated `google.maps.Marker`), dark colour scheme, and a satellite toggle. It is loaded with `@googlemaps/js-api-loader` v2 (`setOptions` / `importLibrary`).
- **Viewport-based loading:** `GET /api/v1/issues/map?north&south&east&west&zoom…` is called with a debounce on every camera change. Stale requests are cancelled and nearby pans are served from a client cache. Views that cross the date line are handled.
- **Server-side aggregation:** when an area holds more reports than the zoom-dependent limit, the API returns grid cells (count + centroid) instead of thousands of rows.
- **Custom markers:** a category icon, a status colour (Submitted blue → Resolved green), a severity badge, hover and selected states, and accessible labels.
- **Clustering** with `@googlemaps/markerclusterer`. Each cluster bubble's ring shows the status mix inside it, and clicking a cluster zooms into it.
- **Three display modes:** pins, clusters, and a heatmap (deck.gl `HeatmapLayer`, lazy-loaded, built from real counts). Google's own heatmap layer was removed in Maps JS v3.65.
- **Real-time:** Socket.IO tile rooms. A client only receives events for the area it is looking at. Markers update in place, with no duplicates and no page refresh.
- **Preview panel** with photo, status, severity, address, date, department, supports and a link to the full complaint. It sits on the right on desktop and becomes a bottom sheet on mobile.
- **Filters** by category, status, severity, date and department, with active-filter chips, a result count and a loading state.
- **Search** with Places API (New) `AutocompleteSuggestion` and session tokens (one billed session per selected place).
- **Controls:** zoom (animated), my location, recenter, fullscreen, and a map/list toggle.
- **Security and cost:** rate limits, zod validation, and JWT auth with roles for create and status changes. Public responses never include reporter data. No geocoding calls are made at runtime.

## Project layout

```
server/   Express 5 + Prisma 7 + PostgreSQL + Socket.IO (TypeScript)
client/   React 19 + Vite + Google Maps JS API (TypeScript)
docs/     Architecture, Google Cloud setup, integration guide
```

## Easiest start (Windows)

Double-click **`start.bat`**. It checks for Node.js (and offers to install it), creates the config files, installs the packages, starts a private PostgreSQL inside the project (no database install needed), creates the tables, adds sample data and opens http://localhost:5180. It asks once for your Google Maps key and Map ID; you can press Enter to skip that and add them later in `client\.env.local`.

**Forgot the admin password?** Double-click **`reset-admin.bat`**. It shows the admin account and lets you set a new password (typed hidden). On other systems, run `npm run admin:reset` in `server/`.

## Quick start (any OS, manual)

**Requirements:** Node 20.19+. PostgreSQL 14+, or run `npm run db:local` in `server/` for a private local PostgreSQL on port 5433 (then use `DATABASE_URL=postgresql://postgres:postgres@localhost:5433/civicpulse`).

```bash
# 1. Database + API
cd server
cp .env.example .env            # set DATABASE_URL
npm install                     # also runs `prisma generate`
npm run db:migrate              # prisma migrate deploy
npm run db:seed                 # creates the departments (no demo complaints)
npm run dev                     # http://localhost:4000

# 2. Web app (new terminal)
cd client
cp .env.example .env.local      # add your Maps API key + Map ID (see docs/GOOGLE_CLOUD_SETUP.md)
npm install
npm run dev                     # http://localhost:5180

```

Open the app, click **Report issue** and create an account. The first account is the admin.

Open http://localhost:5180. Add `?debug=1` to see fetch, cache and marker-diff timings.

## Hosting it for free (Render + Neon)

The whole app runs as one Node server: it serves the built website, the API and the live updates. Complaint photos are stored in the database, so nothing is lost when a free host wipes its disk.

1. **Database:** create a free project on [Neon](https://neon.tech) and copy its connection string.
2. **Server:** on [Render](https://render.com) choose **New → Blueprint** and pick this repository. `render.yaml` sets everything up. When asked, paste:
   - `DATABASE_URL`: the Neon connection string
   - `ADMIN_EMAILS`: your email. Sign up on the live site with it to become the admin.
3. Render runs `npm run build` (builds the website and server, applies database migrations, creates the departments) and then `npm start`.

On Render's free plan the server sleeps after 15 minutes without visitors, so the first visit after a quiet spell takes about a minute to load.

## Tests

| Suite | Command | What it covers |
|---|---|---|
| Server (44 tests) | `cd server && npm test` | Validation, bbox and date-line queries, every filter, aggregation, privacy of public payloads, sign-up/login/roles, photo uploads, report list/detail/updates, analytics, socket room delivery. Runs against a real Postgres (`TEST_DATABASE_URL`, default `postgres@localhost/civicpulse_test`). |
| Client (24 tests) | `cd client && npm test` | Geo maths, viewport cache, realtime merging, filter serialization, marker DOM. |
| End-to-end, whole app (11 checks) | `cd client && npm run e2e:app` | On an empty install, through the real UI: sign-up (first = admin), report with photo, live update in a second browser, Reports search and detail, official status change, Analytics, Settings and roles, sign-in errors, mobile tab bar. |
| End-to-end, Google (14 checks) | `cd client && npm run e2e` | Real UI + API + DB + Socket.IO in Chrome, with Google Maps replaced by `e2e/mock-google-maps.js`. Needs the API and Vite running (Vite with any non-empty key/Map ID). |
| End-to-end, OpenStreetMap (13 checks) | `cd client && npm run e2e:osm` | The same flows on the real Leaflet engine, with nothing mocked. Needs Vite started with `VITE_MAP_PROVIDER=osm` or no key. |
| Benchmark | `cd server && SEED_COUNT=100000 npm run db:seed && npm run bench` | Map-query latency and payload size. |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design, the measured numbers, and what has **not** been tested yet.

## Docs

- [Architecture, performance and test results](docs/ARCHITECTURE.md)
- [Google Cloud setup, key restrictions, quotas and budget alerts](docs/GOOGLE_CLOUD_SETUP.md)
- [Merging this into an existing CivicPulse codebase](docs/INTEGRATION.md)
