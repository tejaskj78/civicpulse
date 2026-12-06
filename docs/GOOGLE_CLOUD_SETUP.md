# Google Cloud setup, security and cost control

## 1. APIs to enable

In Google Cloud Console, go to **APIs & Services → Library** and enable:

| API | Used for | Billed when |
|---|---|---|
| Maps JavaScript API | The map | Once per map load (the map is created once per page; filters and pans don't reload it) |
| Places API (New) | Location search box | Autocomplete session + one `fetchFields` per selected place |

**Geocoding API is not used by this feature.** Every issue already stores its coordinates and address, so the map never geocodes. If your reporting form geocodes, do it **once, on the server, at submission time** with a separate server key, and store the result.

## 2. Browser API key (`VITE_GOOGLE_MAPS_API_KEY`)

Under **APIs & Services → Credentials → Create credentials → API key**:

- **Application restrictions → Websites (HTTP referrers):**
  - `https://your-civicpulse-domain.com/*`
  - `http://localhost:5180/*` (development only; better to use a separate dev key)
- **API restrictions → Restrict key:** Maps JavaScript API and Places API (New). Nothing else.

This key is public by design: it ships in the browser bundle. The referrer and API restrictions are what protect it. **Never put a server key in `VITE_*` variables.**

If the key is rejected, Google calls `gm_authFailure` and the app shows a clear error screen.

## 3. Map ID (`VITE_GOOGLE_MAPS_MAP_ID`)

Advanced Markers require a Map ID.

1. Go to **Google Maps Platform → Map Management → Create Map ID**.
2. Choose type **JavaScript**, rendering **Vector**. Vector rendering is needed for smooth fractional zoom and for the deck.gl heatmap.
3. Optional: attach a cloud map style. The app requests `colorScheme: "DARK"`, so set up the style's dark variant.

## 4. Quotas and budget alerts

- **Billing → Budgets & alerts:** create a monthly budget with alerts at 50 / 90 / 100 %.
- **APIs & Services → [API] → Quotas:** cap daily requests, especially for Places API (New), e.g. *Autocomplete requests per day*. When a cap is reached, search fails gracefully ("Search is unavailable right now") and the map keeps working.
- **Monitoring:** **Google Maps Platform → Metrics** shows calls per API and per key. Add an alerting policy on request count if you expect bursts.

## 5. What the app does to keep costs down

- One map instance per page. Re-renders, filter changes and StrictMode never recreate it.
- Places is loaded lazily, only once the user types three or more characters, with a 250 ms debounce and a session token per search.
- `fetchFields` only asks for `location`, `viewport` and `displayName`.
- No Geocoding calls.
- Your own API (not Google) serves all issue data, with padding and a client cache so small pans don't trigger requests.

## 6. Backend protections (already implemented)

- `GET /api/v1/issues/map`: rate limit (`MAP_RATE_LIMIT_PER_MINUTE`, default 240/IP), zod validation of every parameter, and point and cell caps per zoom.
- `POST /api/v1/issues`: JWT required, rate limit (`CREATE_RATE_LIMIT_PER_MINUTE`, default 10/IP), body validated, 32 KB body limit.
- `PATCH /api/v1/issues/:id/status`: JWT with `OFFICIAL` or `ADMIN` role.
- Public map, preview and socket payloads are built from an explicit allow-list. Reporter identity is never selected.
- `helmet`, CORS allow-list (`CORS_ORIGINS`), gzip.
- `trust proxy = 1` so rate limits see real client IPs behind one reverse proxy. Adjust this to match your hosting.
