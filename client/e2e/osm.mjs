/**
 * End-to-end test of the free OpenStreetMap (Leaflet) mode against the REAL
 * API, database and Socket.IO. Unlike run.mjs, nothing is mocked: Leaflet and
 * the marker-cluster/heat plugins are the real libraries. (Map tiles and Photon
 * search need internet access; the test passes without them.)
 *
 * Prereqs: API on :4000 with ALLOW_DEV_TOKENS=true and demo data (npm run db:seed:demo — test databases only) and Vite started with
 * VITE_MAP_PROVIDER=osm (or without a Google key).
 *   E2E_URL=http://localhost:5181 node e2e/osm.mjs
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const APP = process.env.E2E_URL ?? "http://localhost:5180";
const API = process.env.E2E_API ?? "http://localhost:4000";
const CHANNEL = process.env.E2E_CHANNEL ?? "chrome";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const results = [];
async function step(name, fn) {
  try {
    const note = await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}${note ? `  (${note})` : ""}`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`  ✗ ${name}\n      ${e.message.split("\n")[0]}`);
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m);
};
async function token(email) {
  const r = await fetch(`${API}/api/v1/dev/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
  assert(r.ok, `dev token ${r.status}`);
  return (await r.json()).token;
}
const setView = (page, lat, lng, zoom) => page.evaluate(([a, b, z]) => window.__cpEngine.setView({ lat: a, lng: b }, z), [lat, lng, zoom]);
const lastMapResponse = (page) =>
  page.evaluate(async () => {
    const url = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.includes("/issues/map?")).pop();
    return (await fetch(url)).json();
  });

const browser = await chromium.launch({ channel: CHANNEL || undefined, headless: true });
console.log(`OSM E2E against ${APP}\n`);

{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const reqs = [];
  page.on("request", (r) => r.url().includes("/api/v1/issues/map?") && reqs.push(r.url()));
  await page.addInitScript(() => sessionStorage.clear());

  await step("Loads the free OpenStreetMap engine with database reports", async () => {
    await page.goto(`${APP}/?debug=1`);
    await page.waitForSelector('.cp-map[data-provider="osm"].leaflet-container', { timeout: 15000 });
    await page.waitForSelector(".leaflet-marker-icon .cp-cluster, .leaflet-marker-icon .cp-marker", { timeout: 15000 });
    assert(!(await page.locator(".cp-fatal").count()), "fatal error state");
    const attribution = await page.locator(".leaflet-control-attribution").innerText();
    assert(attribution.includes("OpenStreetMap"), "OSM attribution missing");
    return `${await page.locator(".cp-stats strong").innerText()} reports in view; attribution shown`;
  });

  await step("Clusters cover every loaded report", async () => {
    await page.waitForTimeout(800);
    const r = await lastMapResponse(page);
    const shown = await page.$$eval(".leaflet-marker-icon", (els) =>
      els.reduce((s, e) => {
        const c = e.querySelector(".cp-cluster__count");
        return s + (c ? Number(c.textContent.replace("k", "e3")) : e.querySelector(".cp-marker") ? 1 : 0);
      }, 0),
    );
    const clusters = await page.locator(".leaflet-marker-icon .cp-cluster").count();
    assert(clusters > 0, "no clusters");
    assert(Math.abs(shown - r.points.length) <= r.points.length * 0.02, `clusters show ${shown}, loaded ${r.points.length}`);
    await page.screenshot({ path: `${SHOTS}osm-clusters.png` });
    return `${clusters} clusters + singles = ${shown} of ${r.points.length} loaded`;
  });

  await step("Pins mode: one marker per report, no clusters", async () => {
    await page.getByRole("radio", { name: "Pins" }).click();
    await page.waitForTimeout(600);
    const r = await lastMapResponse(page);
    const pins = await page.locator(".leaflet-marker-icon .cp-marker").count();
    const clusters = await page.locator(".leaflet-marker-icon .cp-cluster").count();
    assert(pins === r.points.length, `pins ${pins} != ${r.points.length}`);
    assert(clusters === 0, `${clusters} clusters left`);
    await page.screenshot({ path: `${SHOTS}osm-pins.png` });
    return `${pins} pins`;
  });

  await step("Clicking a marker opens the preview", async () => {
    const marker = page.locator(".leaflet-marker-icon .cp-marker").first();
    const id = await marker.getAttribute("data-id");
    await marker.dispatchEvent("click");
    await page.waitForSelector(".cp-issue__title", { timeout: 5000 });
    const title = await page.locator(".cp-issue__title").innerText();
    const preview = await (await fetch(`${API}/api/v1/issues/${id}/preview`)).json();
    assert(title === preview.issue.title, "title mismatch");
    assert(await page.locator(`.cp-marker[data-id="${id}"].is-selected`).count(), "not marked selected");
    await page.screenshot({ path: `${SHOTS}osm-preview.png` });
    await page.getByRole("button", { name: "Close details" }).click();
    return `"${title}"`;
  });

  await step("Dragging to another city loads its reports", async () => {
    const before = reqs.length;
    await setView(page, 12.3052, 76.6552, 13); // Mysuru
    await page.waitForTimeout(900);
    assert(reqs.length > before, "no fetch");
    const u = new URL(reqs.at(-1));
    assert(Number(u.searchParams.get("west")) < 76.66 && Number(u.searchParams.get("east")) > 76.66, "bbox doesn't cover Mysuru");
    await setView(page, 12.9352, 77.6245, 14);
    await page.waitForTimeout(900);
    return `bbox ${u.searchParams.get("west")}…${u.searchParams.get("east")}`;
  });

  await step("Filters update the markers", async () => {
    await page.getByRole("button", { name: /Filters/ }).click();
    await page.getByRole("button", { name: "Pothole", exact: true }).click();
    await page.waitForTimeout(900);
    const labels = await page.$$eval(".leaflet-marker-icon", (els) => els.map((e) => e.getAttribute("title")).filter((t) => t?.includes("issue")));
    assert(labels.length > 0 && labels.every((l) => l.startsWith("Pothole")), "non-pothole visible");
    await page.getByRole("button", { name: "Clear all" }).click();
    await page.getByRole("button", { name: "Close filters" }).click();
    await page.waitForTimeout(900);
    return `${labels.length} pothole markers`;
  });

  let createdId = "";
  await step("New report appears live, then re-colours on status change", async () => {
    const center = await page.evaluate(() => window.__cpEngine.getCamera().center);
    const t = await token("citizen@civicpulse.dev");
    const res = await fetch(`${API}/api/v1/issues`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify({ title: "OSM live pothole", description: "e2e", category: "POTHOLE", severity: "HIGH", latitude: center.lat, longitude: center.lng, address: "Koramangala" }),
    });
    assert(res.status === 201, `create ${res.status}`);
    createdId = (await res.json()).issue.id;
    await page.waitForSelector(`.cp-marker[data-id="${createdId}"]`, { timeout: 5000 });
    const o = await token("official@civicpulse.dev");
    const p = await fetch(`${API}/api/v1/issues/${createdId}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${o}` },
      body: JSON.stringify({ status: "RESOLVED" }),
    });
    assert(p.ok, `patch ${p.status}`);
    await page.waitForSelector(`.cp-marker[data-id="${createdId}"][data-status="RESOLVED"]`, { timeout: 5000 });
    assert((await page.locator(`.cp-marker[data-id="${createdId}"]`).count()) === 1, "duplicate marker");
    return "appeared SUBMITTED → RESOLVED, no duplicates";
  });

  await step("Heatmap draws real density and hides markers", async () => {
    await page.getByRole("radio", { name: "Heatmap" }).click();
    await page.waitForTimeout(800);
    const markers = await page.locator(".leaflet-marker-icon .cp-marker, .leaflet-marker-icon .cp-cluster").count();
    const painted = await page.evaluate(() => {
      const c = [...document.querySelectorAll(".cp-map canvas")].pop();
      if (!c) return 0;
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4 * 16) if (d[i] > 0) n++;
      return n;
    });
    assert(markers === 0, `${markers} markers still shown`);
    assert(painted > 100, "heatmap canvas is empty");
    await page.screenshot({ path: `${SHOTS}osm-heatmap.png` });
    await page.getByRole("radio", { name: "Clusters", exact: true }).click();
    await page.waitForTimeout(600);
    assert((await page.locator(".leaflet-marker-icon .cp-cluster").count()) > 0, "clusters didn't return");
    return `${painted} painted samples`;
  });

  await step("Clicking a cluster zooms in", async () => {
    await setView(page, 12.97, 77.62, 12);
    await page.waitForTimeout(900);
    const z0 = await page.evaluate(() => window.__cpEngine.getCamera().zoom);
    const target = await page.evaluate(() => {
      const map = document.querySelector(".cp-map").getBoundingClientRect();
      const cx = map.left + map.width / 2, cy = map.top + map.height / 2;
      let best = null;
      for (const el of document.querySelectorAll(".leaflet-marker-icon .cp-cluster")) {
        const r = el.getBoundingClientRect();
        const d = Math.hypot(r.x + r.width / 2 - cx, r.y + r.height / 2 - cy);
        if (!best || d < best.d) best = { d, x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
      return best;
    });
    assert(target, "no cluster on screen");
    await page.mouse.click(target.x, target.y);
    await page.waitForTimeout(900);
    const z1 = await page.evaluate(() => window.__cpEngine.getCamera().zoom);
    assert(z1 > z0, `zoom ${z0} → ${z1}`);
    return `zoom ${z0} → ${z1}`;
  });

  await step("Zoom buttons and satellite toggle work", async () => {
    const z0 = await page.evaluate(() => window.__cpEngine.getCamera().zoom);
    await page.getByRole("button", { name: "Zoom out" }).click();
    await page.waitForTimeout(600);
    const z1 = await page.evaluate(() => window.__cpEngine.getCamera().zoom);
    await page.getByRole("button", { name: "Switch to satellite" }).click();
    await page.waitForTimeout(300);
    const sat = await page.evaluate(() => [...document.querySelectorAll(".leaflet-tile")].some((t) => t.src.includes("arcgisonline")));
    await page.getByRole("button", { name: "Switch to map" }).click();
    assert(z1 < z0, "zoom out failed");
    assert(sat, "satellite tiles not requested");
    return `zoom ${z0} → ${z1}; satellite tiles requested`;
  });

  await step("Search fails gracefully when offline (works online)", async () => {
    await page.getByRole("combobox", { name: /Search for a city/ }).fill("Koramangala");
    await page.waitForTimeout(1500);
    const err = await page.locator(".cp-search__error, .cp-search__list [role=option]").count();
    assert(err > 0, "no result or error message");
    const txt = await page.locator(".cp-search__list").innerText();
    await page.getByRole("button", { name: "Clear search" }).click();
    return txt.split("\n")[0];
  });

  await step("No JavaScript errors", async () => {
    assert(errors.length === 0, errors.join(" | "));
  });
  await ctx.close();
}

await step("Mobile: bottom sheet on OpenStreetMap", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => sessionStorage.clear());
  await page.goto(`${APP}/?debug=1`);
  await page.waitForSelector(".leaflet-marker-icon", { timeout: 15000 });
  await setView(page, 12.9352, 77.6245, 16);
  await page.getByRole("radio", { name: "Pins" }).click();
  await page.waitForTimeout(900);
  const target = await page.evaluate(() => {
    for (const el of document.querySelectorAll(".cp-marker .cp-marker__pin")) {
      const r = el.getBoundingClientRect();
      if (r.x > 30 && r.x < 330 && r.y > 180 && r.y < 640) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  });
  assert(target, "no tappable pin");
  await page.mouse.click(target.x, target.y);
  await page.waitForSelector(".cp-issue__title", { timeout: 5000 });
  await page.waitForTimeout(400);
  const box = await page.locator(".cp-issue").boundingBox();
  assert(Math.round(box.width) === 390 && Math.abs(box.y + box.height - (await page.locator(".cp-sidebar").boundingBox()).y) < 2, JSON.stringify(box));
  await page.screenshot({ path: `${SHOTS}osm-mobile.png` });
  await ctx.close();
  return `sheet ${Math.round(box.height)}px`;
});

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed.`);
process.exit(failed ? 1 : 0);
