# Merging into an existing CivicPulse codebase

This repo is self-contained so it runs on its own, but it was built to drop into an existing CivicPulse app. This guide covers what to copy and what to adapt.

## Backend

| Copy | Notes |
|---|---|
| `server/src/geo.ts` | Pure helpers, no dependencies. |
| `server/src/issues/map.ts` | Map query + validation. Needs Prisma's `Prisma.sql` and your `Issue` table. |
| `server/src/issues/public.ts` | The public field allow-list. Review it against your schema. |
| `server/src/issues/routes.ts` | Mount it under `/api/v1`. Replace `requireAuth` / `requireRole` with your middleware. Routes only need `req.user = { id, role }`. |
| `server/src/realtime.ts` | If you already run Socket.IO, copy the `map:subscribe` handler and the two `emit…` functions onto your existing `io`. |

**Schema.** Your `Issue` model needs `latitude`, `longitude` (Float), `address`, `category`, `severity`, `status`, `createdAt`, `departmentId`, plus `title`, `description`, `photoUrl` and `supportCount` for the preview. Compare with `server/prisma/schema.prisma`. If your enum values or column names differ, change them in `map.ts` (raw SQL uses quoted Prisma column names) and in `client/src/types.ts`.

Add the indexes if you're missing them:

```prisma
@@index([latitude, longitude])
@@index([status, category])
@@index([createdAt])
@@index([departmentId])
```

Then run `npx prisma migrate dev --name civic_map_indexes`.

**Emit events from your existing write paths.** Wherever your app creates an issue or changes its status (citizen form, admin panel, background jobs), call:

```ts
events.emitIssueCreated(toMapPoint(issue));            // after create
events.emitIssueUpdated(toMapPoint(issue), ["status"]); // after status change
```

`toMapPoint` needs the issue selected with `previewSelect` (or at least the map fields + `department.id`).

**Multiple server instances.** Add `@socket.io/redis-adapter`. Delivery is room-based, so nothing else changes.

## Frontend

Copy `client/src/` into a feature folder (e.g. `src/features/city-map/`) and render `<MapPage />` on your map route. Then:

- **Router / layout:** replace `Sidebar` in `components/Chrome.tsx` with your app's navigation, or delete it if your layout already has one.
- **Auth token:** the socket handshake reads `localStorage[VITE_AUTH_TOKEN_STORAGE_KEY]`. Point it at your key, or change `readAuthToken()` in `config.ts`.
- **Full complaint page:** "View full complaint" opens the built-in `#/reports/<id>` page (`pages/ReportDetailPage.tsx`). Point it at your own route in `components/IssuePanel.tsx` if you have one.
- **Design system:** all colours, radii and shadows are CSS variables at the top of `styles.css`. Map them to your tokens. Status colours live in `maps/markerStyles.ts`.
- **Next.js:** render `MapPage` client-only (`"use client"` + `dynamic(() => import(...), { ssr: false })`), because it touches `window` and Google Maps.

Dependencies to add:

```
@googlemaps/js-api-loader @googlemaps/markerclusterer socket.io-client
@deck.gl/google-maps @deck.gl/aggregation-layers @deck.gl/core
-D @types/google.maps
```

## Optional: PostGIS

The default B-tree index on `(latitude, longitude)` measured 9–50 ms at 100,000 reports (see ARCHITECTURE.md). That's enough for a city-scale app. Move to PostGIS when you pass roughly 1M reports, or need radius and polygon queries (wards, "near me"):

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
ALTER TABLE "Issue"
  ADD COLUMN "geom" geometry(Point, 4326)
  GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint("longitude", "latitude"), 4326)) STORED;
CREATE INDEX "Issue_geom_gist" ON "Issue" USING GIST ("geom");
```

Declare it in Prisma as `geom Unsupported("geometry(Point, 4326)")?` so migrations don't flag drift. In `buildWhere` (`server/src/issues/map.ts`), replace the latitude/longitude ranges with one envelope per longitude range:

```sql
"geom" && ST_MakeEnvelope(west, south, east, north, 4326)
```

**Untested:** this PostGIS variant was not run, because the build environment had no PostGIS. Run the server tests against a PostGIS database after switching.
