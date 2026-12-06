/**
 * Full-app E2E on a FRESH, EMPTY install (no demo data), through the real UI:
 * sign-up (first account = admin) → report an issue with a photo → it appears
 * live in a second browser → Reports list/search/detail → official status
 * change → Analytics → Settings (preferences, roles) → mobile tab bar.
 *
 * Prereqs: empty database (departments only), API on :4000, Vite on E2E_URL.
 *   E2E_URL=http://localhost:5181 node e2e/app.mjs
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const APP = process.env.E2E_URL ?? "http://localhost:5180";
const CHANNEL = process.env.E2E_CHANNEL ?? "chrome";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

// 2x2 red PNG, generated so no image file is needed.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==", "base64");

const results = [];
async function step(name, fn) {
  try {
    const note = await fn();
    results.push(true);
    console.log(`  ✓ ${name}${note ? `  (${note})` : ""}`);
  } catch (e) {
    results.push(false);
    console.log(`  ✗ ${name}\n      ${e.message.split("\n")[0]}`);
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m);
};

const browser = await chromium.launch({ channel: CHANNEL || undefined, headless: true });
console.log(`App E2E against ${APP}\n`);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, geolocation: { latitude: 12.9352, longitude: 77.6245 }, permissions: ["geolocation"] });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/Failed to load resource|tile|photon/i.test(m.text()) && errors.push(m.text()));

// A second, anonymous visitor watching the map for live updates.
const viewer = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();

let issueId = "";

await step("Fresh install: empty map invites the first report", async () => {
  await page.goto(`${APP}/#/map`);
  await page.waitForSelector(".leaflet-container", { timeout: 15000 });
  await page.waitForSelector(".cp-empty-map", { timeout: 10000 });
  assert((await page.locator(".leaflet-marker-icon .cp-marker, .leaflet-marker-icon .cp-cluster").count()) === 0, "markers on an empty install");
  await viewer.goto(`${APP}/#/map`);
  await viewer.waitForSelector(".cp-empty-map", { timeout: 10000 });
  return await page.locator(".cp-empty-map strong").innerText();
});

await step("Report issue asks to sign in; first account becomes admin", async () => {
  await page.getByRole("button", { name: /Report issue/ }).click();
  await page.waitForURL(/#\/login\?next=report/);
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Full name").fill("Tejas KJ");
  await page.getByLabel("Email").fill("tejas@example.com");
  await page.getByLabel("Password").fill("supersecret1");
  await page.getByRole("button", { name: "Create account" }).last().click();
  await page.waitForURL(/#\/report-new/);
  await page.waitForSelector(".cp-picker-bar");
  return "back on the map, picking a location";
});

await step("Pick location with GPS, fill the form with a photo, submit", async () => {
  await page.getByRole("button", { name: /My location/ }).click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Use this spot" }).click();
  await page.waitForSelector(".cp-report-form");
  await page.screenshot({ path: `${SHOTS}app-report-form.png` });
  // Submitting without a category is caught client-side.
  await page.getByRole("button", { name: /Submit report/ }).click();
  assert((await page.locator(".cp-report-form .cp-form-error").innerText()).includes("kind of problem"), "no category validation");
  await page.locator(".cp-report-form").getByRole("button", { name: "Pothole" }).click();
  assert((await page.getByLabel("Title").inputValue()) === "Pothole on the road", "title not suggested");
  await page.getByRole("radio", { name: "High" }).click();
  await page.getByLabel("Description").fill("Deep pothole near the bus stop, two bikes fell yesterday.");
  const addr = page.getByLabel(/Address or landmark/);
  if (!(await addr.inputValue())) await addr.fill("80 Feet Road, Koramangala");
  await page.locator('.cp-report-form input[type="file"]').setInputFiles({ name: "pothole.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".cp-photo-preview img");
  await page.getByRole("button", { name: /Submit report/ }).click();
  await page.waitForURL(/#\/map\?issue=/, { timeout: 10000 });
  issueId = new URL(page.url().replace("#/", "")).searchParams.get("issue");
  await page.waitForSelector(".cp-banner--success");
  await page.waitForSelector(".cp-issue__title");
  assert((await page.locator(".cp-issue__title").innerText()) === "Pothole on the road", "preview title");
  const img = await page.locator(".cp-issue__photo img").getAttribute("src");
  assert(img?.startsWith("/uploads/"), `photo src ${img}`);
  const loaded = await page.locator(".cp-issue__photo img").evaluate((el) => el.complete && el.naturalWidth > 0);
  assert(loaded, "photo did not load");
  await page.screenshot({ path: `${SHOTS}app-submitted.png` });
  // "View full complaint" opens the complaint's own page.
  await page.getByRole("link", { name: /View full complaint/ }).click();
  await page.waitForURL(new RegExp(`#/reports/${issueId}$`));
  await page.waitForSelector(".cp-detail__main h1");
  await page.goBack();
  return `issue ${issueId}, photo served from ${img}`;
});

await step("A second visitor sees the new report appear live", async () => {
  await viewer.waitForSelector(`.cp-marker[data-id="${issueId}"]`, { timeout: 8000 });
  return "marker appeared without reload";
});

await step("Reports page lists, searches and opens the report", async () => {
  await page.getByRole("link", { name: "Reports" }).first().click();
  await page.waitForSelector(".cp-table__row");
  assert((await page.locator(".cp-table__row").count()) === 1, "row count");
  await page.getByLabel("Search reports").fill("bus stop");
  await page.waitForTimeout(700);
  assert((await page.locator(".cp-table__row").count()) === 1, "search lost the report");
  await page.getByLabel("Search reports").fill("streetlight xyz");
  await page.waitForSelector("text=No reports match these filters.");
  await page.getByLabel("Search reports").fill("");
  await page.waitForSelector(".cp-table__row");
  await page.screenshot({ path: `${SHOTS}app-reports.png` });
  await page.locator(".cp-table__title").first().click();
  await page.waitForSelector(".cp-detail__main h1");
  return await page.locator(".cp-detail__main h1").innerText();
});

await step("Admin changes status and department; the live map re-colours", async () => {
  await page.getByLabel("Status").selectOption("IN_PROGRESS");
  await page.getByLabel("Department").selectOption({ label: "Traffic Engineering" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForSelector("text=Saved. The map updates live.");
  assert((await page.locator(".cp-detail__main .cp-pill").innerText()).includes("In progress"), "pill not updated");
  await viewer.waitForSelector(`.cp-marker[data-id="${issueId}"][data-status="IN_PROGRESS"]`, { timeout: 8000 });
  await page.screenshot({ path: `${SHOTS}app-detail.png` });
  await page.getByLabel("Status").selectOption("RESOLVED");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForSelector("text=Resolved", { timeout: 5000 });
  return "viewer saw IN_PROGRESS; then resolved";
});

await step("Analytics shows real numbers and charts", async () => {
  await page.getByRole("link", { name: "Analytics" }).first().click();
  await page.waitForSelector(".cp-kpi");
  const kpis = await page.locator(".cp-kpi strong").allInnerTexts();
  assert(kpis[0] === "1" && kpis[2] === "1", `kpis ${kpis}`);
  assert((await page.locator(".cp-chart svg polyline").count()) === 2, "trend lines");
  await page.locator(".cp-chart svg").hover();
  await page.waitForSelector(".cp-tooltip");
  await page.screenshot({ path: `${SHOTS}app-analytics.png` });
  await page.getByRole("button", { name: "Show table" }).first().click();
  assert((await page.locator(".cp-chart-card table").count()) >= 1, "table view");
  return `KPIs ${kpis.join(" / ")}`;
});

let citizen;
await step("Settings: preferences apply to the map; admin promotes a new official", async () => {
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.waitForSelector("text=People and roles");
  await page.getByRole("radiogroup", { name: "Default view" }).getByRole("radio", { name: "Pins" }).click();

  citizen = await (await browser.newContext()).newPage();
  await citizen.goto(`${APP}/#/login`);
  await citizen.getByRole("tab", { name: "Create account" }).click();
  await citizen.getByLabel("Full name").fill("Ward Officer");
  await citizen.getByLabel("Email").fill("officer@example.com");
  await citizen.getByLabel("Password").fill("password123");
  await citizen.getByRole("button", { name: "Create account" }).last().click();
  await citizen.waitForURL(/#\/map/);
  await citizen.goto(`${APP}/#/reports/${issueId}`);
  await citizen.waitForSelector(".cp-detail__main h1");
  assert((await citizen.locator(".cp-detail__side").count()) === 0, "citizen sees manage panel");

  await page.reload();
  await page.waitForSelector("text=Ward Officer");
  await page.getByLabel("Role of Ward Officer").selectOption("OFFICIAL");
  await page.waitForTimeout(500);
  assert((await page.getByLabel("Role of Tejas KJ").isDisabled()), "admin can change own role");
  await page.screenshot({ path: `${SHOTS}app-settings.png` });

  await citizen.reload();
  await citizen.waitForSelector(".cp-detail__side", { timeout: 8000 });

  await page.getByRole("link", { name: "City map" }).click();
  await page.waitForSelector(".leaflet-container");
  assert((await page.locator(".cp-modes [aria-checked=true]").innerText()) === "Pins", "default view not applied");
  return "Pins default applied; promoted user now sees Manage";
});

await step("Sign out and back in", async () => {
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByRole("button", { name: /Sign out/ }).click();
  await page.waitForURL(/#\/map/);
  await page.goto(`${APP}/#/login`);
  await page.getByLabel("Email").fill("tejas@example.com");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).last().click();
  await page.waitForSelector("text=Wrong email or password.");
  await page.getByLabel("Password").fill("supersecret1");
  await page.getByRole("button", { name: "Sign in" }).last().click();
  await page.waitForURL(/#\/map/);
  return "wrong password rejected, right one accepted";
});

await step("Mobile: bottom tab bar navigates between pages", async () => {
  const m = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await m.goto(`${APP}/#/map`);
  await m.waitForSelector(".leaflet-container");
  const bar = await m.locator(".cp-sidebar").boundingBox();
  assert(bar && Math.round(bar.y + bar.height) === 844 && bar.width === 390, `tab bar ${JSON.stringify(bar)}`);
  await m.screenshot({ path: `${SHOTS}app-mobile-map.png` });
  await m.locator(".cp-sidebar").getByRole("link", { name: /Reports/ }).click();
  await m.waitForSelector(".cp-table__row");
  await m.screenshot({ path: `${SHOTS}app-mobile-reports.png` });
  await m.locator(".cp-sidebar").getByRole("link", { name: /Analytics/ }).click();
  await m.waitForSelector(".cp-kpi");
  return "map → reports → analytics";
});

await step("No JavaScript errors", async () => {
  assert(errors.length === 0, errors.slice(0, 3).join(" | "));
});

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed.`);
process.exit(failed ? 1 : 0);
