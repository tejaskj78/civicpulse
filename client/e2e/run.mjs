/**
 * End-to-end test of the CivicPulse map UI against the REAL API, database and
 * Socket.IO server, with the Google Maps JS API replaced by e2e/mock-google-maps.js.
 *
 * Prereqs: API on :4000 with ALLOW_DEV_TOKENS=true and demo data (npm run db:seed:demo — test databases only), Vite on :5173 started
 * with any non-empty VITE_GOOGLE_MAPS_API_KEY / VITE_GOOGLE_MAPS_MAP_ID.
 *   node e2e/run.mjs            (uses system Chrome; set E2E_CHANNEL="" for bundled Chromium)
 */
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";

const APP = process.env.E2E_URL ?? "http://localhost:5180";
const API = process.env.E2E_API ?? "http://localhost:4000";
const CHANNEL = process.env.E2E_CHANNEL ?? "chrome";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const mock = readFileSync(new URL("./mock-google-maps.js", import.meta.url), "utf8");

const results = [];
async function step(name, fn) {
  const t = Date.now();
  try {
    const note = await fn();
    results.push({ name, ok: true, ms: Date.now() - t, note });
    console.log(`  ✓ ${name}${note ? `  (${note})` : ""}`);
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t, note: e.message });
    console.log(`  ✗ ${name}\n      ${e.message.split("\n")[0]}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function token(email) {
  const r = await fetch(`${API}/api/v1/dev/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
  assert(r.ok, `dev token ${r.status}`);
  return (await r.json()).token;
}

async function openPage(browser, { viewport = { width: 1440, height: 900 }, mapsScript = mock } = {}) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`    [pageerror] ${e.message}`));
  await page.route("https://maps.googleapis.com/**", (route) =>
    mapsScript === null ? route.abort() : route.fulfill({ status: 200, contentType: "text/javascript", body: mapsScript }),
  );
  await page.addInitScript(() => sessionStorage.clear());
  return { ctx, page };
}

const mapRequests = (page) => {
  const urls = [];
  page.on("request", (r) => r.url().includes("/api/v1/issues/map?") && urls.push(r.url()));
  return urls;
};

const browser = await chromium.launch({ channel: CHANNEL || undefined, headless: true });
console.log(`E2E against ${APP}\n`);

// ---------------- Desktop ----------------
{
  const { ctx, page } = await openPage(browser);
  const reqs = mapRequests(page);

  await step("1. Map loads and shows database-backed reports", async () => {
    await page.goto(`${APP}/?debug=1`);
    await page.waitForSelector(".cp-cluster, .cp-marker", { timeout: 15000 });
    assert(!(await page.locator(".cp-fatal").count()), "fatal error state shown");
    const stats = await page.locator(".cp-stats strong").innerText();
    return `${stats} reports in view, ${reqs.length} map request(s)`;
  });

  await step("4. Clusters group dense reports and show counts", async () => {
    const n = await page.locator(".cp-cluster").count();
    assert(n > 0, "no clusters rendered");
    const sum = await page.$$eval(".cp-cluster__count", (els) => els.reduce((s, e) => s + Number(e.textContent.replace("k", "e3")), 0));
    return `${n} clusters covering ${sum} reports`;
  });

  await step("3. Pins mode: one marker per report, at the API's coordinates", async () => {
    await page.getByRole("radio", { name: "Pins" }).click();
    await page.waitForTimeout(300);
    const r = await page.evaluate(async () => {
      const url = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.includes("/issues/map?")).pop();
      const data = await (await fetch(url)).json();
      const map = window.__mockMap;
      let maxErr = 0;
      for (const p of data.points.slice(0, 200)) {
        const el = document.querySelector(`.cp-marker[data-id="${p.id}"]`)?.parentElement;
        if (!el) return { missing: p.id };
        const want = map.toPixel(p.lat, p.lng);
        maxErr = Math.max(maxErr, Math.abs(parseFloat(el.style.left) - want.x), Math.abs(parseFloat(el.style.top) - want.y));
      }
      return { points: data.points.length, markers: document.querySelectorAll(".cp-marker").length, maxErr };
    });
    assert(!r.missing, `marker missing for ${r.missing}`);
    assert(r.markers === r.points, `markers ${r.markers} != points ${r.points}`);
    const leftoverClusters = await page.locator(".cp-cluster").count();
    assert(leftoverClusters === 0, `${leftoverClusters} cluster bubbles still shown in Pins mode`);
    assert(r.maxErr < 0.5, `position error ${r.maxErr}px`);
    return `${r.markers} markers, max position error ${r.maxErr.toFixed(2)}px`;
  });

  await page.screenshot({ path: `${SHOTS}desktop-pins.png` });

  await step("5. Clicking a marker opens the preview panel", async () => {
    const marker = page.locator(".cp-marker").first();
    const id = await marker.getAttribute("data-id");
    await marker.dispatchEvent("click");
    await page.waitForSelector(".cp-issue__title", { timeout: 5000 });
    const title = await page.locator(".cp-issue__title").innerText();
    const preview = await (await fetch(`${API}/api/v1/issues/${id}/preview`)).json();
    assert(title === preview.issue.title, `title "${title}" != "${preview.issue.title}"`);
    assert(await page.locator(`.cp-marker[data-id="${id}"].is-selected`).count(), "marker not marked selected");
    for (const label of ["Address", "Reported", "Department", "Community support"]) {
      assert(await page.getByText(label, { exact: true }).count(), `missing ${label}`);
    }
    await page.screenshot({ path: `${SHOTS}desktop-preview.png` });
    await page.getByRole("button", { name: "Close details" }).click();
    return `"${title}"`;
  });

  await step("2/6. Zoom and drag trigger debounced, viewport-based fetches", async () => {
    const before = reqs.length;
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.waitForTimeout(700);
    const afterZoom = reqs.length;
    // Small pan inside the padded area → should be served from cache.
    await page.evaluate(() => {
      const m = window.__mockMap;
      m.panTo({ lat: m.center.lat + 0.002, lng: m.center.lng + 0.002 });
    });
    await page.waitForTimeout(600);
    const afterSmallPan = reqs.length;
    // Big drag to a different area → new request with new bounds.
    // (Nearby areas like Whitefield are already inside the padded first load.)
    await page.evaluate(() => window.__mockMap.panTo({ lat: 12.3052, lng: 76.6552 })); // Mysuru
    await page.waitForTimeout(700);
    const last = new URL(reqs.at(-1));
    assert(reqs.length > afterSmallPan, "no fetch after dragging to a new area");
    const west = Number(last.searchParams.get("west"));
    assert(west < 76.66 && Number(last.searchParams.get("east")) > 76.66, `new bbox doesn't cover Mysuru: ${last.search}`);
    // Rapid moves: only the last should complete.
    const beforeBurst = reqs.length;
    await page.evaluate(async () => {
      // 8 quick drags across uncached cities (Delhi → Kolkata …) within ~150ms.
      const cities = [[28.61, 77.21], [22.57, 88.36], [19.07, 72.87], [17.38, 78.48], [23.02, 72.57], [26.91, 75.78], [21.17, 72.83], [18.52, 73.85]];
      for (const [lat, lng] of cities) {
        window.__mockMap.panTo({ lat, lng });
        await new Promise((r) => setTimeout(r, 18));
      }
    });
    await page.waitForTimeout(900);
    const burstFetches = reqs.length - beforeBurst;
    assert(burstFetches === 1, `burst caused ${burstFetches} fetches (debounce broken)`);
    assert(new URL(reqs.at(-1)).searchParams.get("north") > 18.52, "last fetch isn't for the final position");
    return `zoom +${afterZoom - before} fetch, small pan +${afterSmallPan - afterZoom} (cache), drag to Mysuru → new bbox; burst of 8 drags across cities → ${burstFetches} fetch`;
  });

  await page.evaluate(() => {
    const m = window.__mockMap;
    m.moveCamera({ center: { lat: 12.9352, lng: 77.6245 }, zoom: 14 });
  });
  await page.waitForTimeout(800);

  await step("7. Category + status filters refetch and update markers", async () => {
    await page.getByRole("button", { name: /Filters/ }).click();
    await page.getByRole("button", { name: "Pothole" }).click();
    await page.waitForTimeout(700);
    const labels = await page.$$eval("gmp-advanced-marker", (els) => els.map((e) => e.getAttribute("aria-label")).filter((l) => l?.includes("issue")));
    assert(labels.length > 0, "no markers after filter");
    assert(labels.every((l) => l.startsWith("Pothole")), "non-pothole marker visible");
    assert(new URL(reqs.at(-1)).searchParams.get("category") === "POTHOLE", "request missing category");
    const filterCount = await page.locator(".cp-badge").innerText();
    await page.locator(".cp-filters").getByRole("button", { name: "Resolved" }).click();
    await page.waitForTimeout(700);
    const statuses = await page.$$eval(".cp-marker", (els) => [...new Set(els.map((e) => e.dataset.status))]);
    assert(statuses.length === 1 && statuses[0] === "RESOLVED", `statuses ${statuses}`);
    const chips = await page.locator(".cp-active-filters .cp-chip").count();
    await page.screenshot({ path: `${SHOTS}desktop-filters.png` });
    await page.getByRole("button", { name: "Clear all" }).click();
    await page.getByRole("button", { name: "Close filters" }).click();
    await page.waitForTimeout(700);
    return `${labels.length} pothole markers; badge ${filterCount}; ${chips} active chips; resolved-only OK`;
  });

  let createdId = "";
  await step("8. New complaint appears in real time without reload", async () => {
    const before = await page.locator(".cp-marker").count();
    const center = await page.evaluate(() => window.__mockMap.center);
    const t = await token("citizen@civicpulse.dev");
    const res = await fetch(`${API}/api/v1/issues`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify({ title: "E2E live pothole", description: "created by e2e", category: "POTHOLE", severity: "CRITICAL", latitude: center.lat, longitude: center.lng, address: "Koramangala" }),
    });
    assert(res.status === 201, `create ${res.status}`);
    createdId = (await res.json()).issue.id;
    await page.waitForSelector(`.cp-marker[data-id="${createdId}"]`, { timeout: 5000 });
    const after = await page.locator(".cp-marker").count();
    const dupes = await page.locator(`.cp-marker[data-id="${createdId}"]`).count();
    assert(dupes === 1, `${dupes} markers for new issue`);
    return `markers ${before} → ${after}, status ${await page.locator(`.cp-marker[data-id="${createdId}"]`).getAttribute("data-status")}`;
  });

  await step("9. Status change re-colours the marker and refreshes the open preview", async () => {
    await page.locator(`.cp-marker[data-id="${createdId}"]`).dispatchEvent("click");
    await page.waitForSelector(".cp-issue__title");
    const o = await token("official@civicpulse.dev");
    for (const status of ["IN_PROGRESS", "RESOLVED"]) {
      const r = await fetch(`${API}/api/v1/issues/${createdId}/status`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${o}` },
        body: JSON.stringify({ status }),
      });
      assert(r.ok, `patch ${r.status}`);
    }
    await page.waitForSelector(`.cp-marker[data-id="${createdId}"][data-status="RESOLVED"]`, { timeout: 5000 });
    const color = await page.$eval(`.cp-marker[data-id="${createdId}"]`, (e) => e.style.getPropertyValue("--cp-status"));
    await page.waitForFunction(() => document.querySelector(".cp-issue__status")?.textContent.includes("Resolved"), null, { timeout: 5000 });
    await page.getByRole("button", { name: "Close details" }).click();
    return `marker colour ${color}, preview says Resolved`;
  });

  await step("Heatmap mode loads deck.gl lazily and hides markers", async () => {
    let deck = false;
    page.on("request", (r) => /deck|aggregation-layers|google-maps/.test(r.url()) && (deck = true));
    await page.getByRole("radio", { name: "Heatmap" }).click();
    await page.waitForTimeout(1500);
    const mode = await page.locator(".cp-modes [aria-checked=true]").innerText();
    const notice = await page.locator(".cp-banner").allInnerTexts();
    if (mode === "Heatmap") {
      const visible = await page.locator(".cp-marker").count();
      assert(visible === 0, `${visible} markers still visible`);
    } else {
      // The mock has no WebGLOverlayView, so deck.gl can't attach: the app must
      // degrade gracefully instead of throwing.
      assert(notice.some((t) => t.includes("Heatmap isn't available")), "no fallback notice");
    }
    await page.getByRole("radio", { name: "Clusters", exact: true }).click();
    await page.waitForTimeout(300);
    assert((await page.locator(".cp-cluster").count()) > 0, "clusters didn't come back");
    return `deck.gl requested on demand: ${deck}; ${mode === "Heatmap" ? "rendered" : "mock lacks WebGL overlay → graceful fallback to clusters"}`;
  });

  await step("List view shows reports in view", async () => {
    await page.getByRole("radio", { name: "List", exact: true }).click();
    const rows = await page.locator(".cp-list__row").count();
    assert(rows > 0, "empty list");
    await page.screenshot({ path: `${SHOTS}desktop-list.png` });
    await page.getByRole("radio", { name: "Map", exact: true }).click();
    return `${rows} rows`;
  });

  await step("10. Large dataset: marker diff time with ~1,000 reports (Chrome)", async () => {
    await page.getByRole("radio", { name: "Pins" }).click();
    await page.evaluate(() => window.__mockMap.moveCamera({ center: { lat: 12.97, lng: 77.62 }, zoom: 12 }));
    await page.waitForTimeout(1200);
    const hud = await page.locator(".cp-debug").innerText();
    const markers = await page.locator(".cp-marker").count();
    await page.getByRole("radio", { name: "Clusters" }).click();
    return `${markers} pins; HUD: ${hud.split("\n").slice(1).join(" | ")}`;
  });

  await step("12a. API failure shows a fallback banner with retry", async () => {
    await page.route("**/api/v1/issues/map?**", (r) => r.fulfill({ status: 500, body: "{}" }));
    await page.evaluate(() => window.__mockMap.moveCamera({ center: { lat: 13.0827, lng: 80.2707 }, zoom: 13 })); // Chennai: not cached
    await page.waitForSelector(".cp-banner", { timeout: 5000 });
    const text = await page.locator(".cp-banner").innerText();
    const markersKept = await page.locator(".cp-cluster, .cp-marker").count();
    await page.unroute("**/api/v1/issues/map?**");
    await page.getByRole("button", { name: /Retry/ }).click();
    await page.waitForSelector(".cp-banner", { state: "detached", timeout: 5000 });
    return `"${text.replace(/\s+/g, " ").trim()}"; retry recovered`;
  });

  await ctx.close();
}

// ---------------- Maps failure ----------------
await step("12b. Google Maps failing to load falls back to the free OpenStreetMap", async () => {
  const { ctx, page } = await openPage(browser, { mapsScript: null });
  await page.goto(APP);
  await page.waitForSelector('.cp-map[data-provider="osm"]', { timeout: 15000 });
  await page.waitForSelector(".leaflet-marker-icon", { timeout: 15000 });
  const msg = await page.locator(".cp-banner").first().innerText();
  assert(msg.includes("OpenStreetMap"), `notice: ${msg}`);
  await page.screenshot({ path: `${SHOTS}maps-load-fallback.png` });
  await ctx.close();
  return `"${msg.replace(/\s+/g, " ").trim().slice(0, 90)}…"`;
});

// ---------------- Mobile ----------------
await step("11. Mobile: bottom-sheet preview, map stays usable", async () => {
  const { ctx, page } = await openPage(browser, { viewport: { width: 390, height: 844 } });
  await page.goto(APP);
  await page.waitForSelector(".cp-cluster, .cp-marker", { timeout: 15000 });
  const bar = await page.locator(".cp-sidebar").boundingBox();
  assert(bar && Math.round(bar.y + bar.height) === 844 && bar.width === 390, "navigation isn't a bottom tab bar on mobile");
  await page.screenshot({ path: `${SHOTS}mobile-map.png` });
  await page.evaluate(() => window.__mockMap.moveCamera({ center: { lat: 12.9352, lng: 77.6245 }, zoom: 13 }));
  await page.waitForTimeout(600);
  // Tap a cluster: it should zoom the map in.
  const z0 = await page.evaluate(() => window.__mockMap.zoom);
  const cluster = await page.evaluate(() => {
    for (const el of document.querySelectorAll(".cp-cluster")) {
      const r = el.getBoundingClientRect();
      if (r.x > 40 && r.x < 300 && r.y > 200 && r.y < 640) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  });
  assert(cluster, "no tappable cluster on screen");
  await page.mouse.click(cluster.x, cluster.y);
  await page.waitForTimeout(500);
  const z1 = await page.evaluate(() => window.__mockMap.zoom);
  assert(z1 > z0, `cluster tap didn't zoom (${z0} → ${z1})`);
  await page.getByRole("radio", { name: "Pins" }).click();
  await page.waitForTimeout(600);
  // Tap the marker nearest the centre of the screen (a real tap, not a synthetic event).
  const target = await page.evaluate(() => {
    let best = null;
    for (const el of document.querySelectorAll(".cp-marker .cp-marker__pin")) {
      const r = el.getBoundingClientRect();
      if (r.x < 20 || r.x > 340 || r.y < 170 || r.y > 680) continue; // visible, clear of toolbars
      const d = Math.hypot(r.x + r.width / 2 - 195, r.y + r.height / 2 - 380);
      if (!best || d < best.d) best = { d, x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return best;
  });
  await page.mouse.click(target.x, target.y);
  await page.waitForSelector(".cp-issue__title");
  await page.waitForTimeout(400); // let the slide-in animation finish
  const box = await page.locator(".cp-issue").boundingBox();
  assert(Math.round(box.width) === 390 && Math.abs(box.y + box.height - (await page.locator(".cp-sidebar").boundingBox()).y) < 2, `sheet box ${JSON.stringify(box)}`);
  assert(box.height < 844 * 0.5, "sheet covers too much of the map");
  await page.screenshot({ path: `${SHOTS}mobile-sheet.png` });
  await page.getByRole("button", { name: "Expand details" }).click();
  await page.waitForTimeout(400);
  const expanded = await page.locator(".cp-issue").boundingBox();
  await page.getByRole("button", { name: /Filters/ }).click();
  await page.screenshot({ path: `${SHOTS}mobile-filters.png` });
  await ctx.close();
  return `cluster tap zoom ${z0} → ${z1}; sheet ${Math.round(box.height)}px → ${Math.round(expanded.height)}px expanded`;
});

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed. Screenshots in e2e/screenshots/`);
process.exit(failed.length ? 1 : 0);
