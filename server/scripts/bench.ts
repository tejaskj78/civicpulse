/**
 * Measures the map query against whatever DATABASE_URL points to.
 *   SEED_COUNT=100000 npm run db:seed && npm run bench
 */
import "dotenv/config";
import { createPrisma } from "../src/db.js";
import { mapQuerySchema, queryMap } from "../src/issues/map.js";

const db = createPrisma(process.env.DATABASE_URL ?? "");
const RUNS = Number(process.env.BENCH_RUNS ?? 30);

const CASES = [
  { name: "street (z16)", q: { north: 12.94, south: 12.93, east: 77.63, west: 77.615, zoom: 16 } },
  { name: "neighbourhood (z14)", q: { north: 12.96, south: 12.91, east: 77.66, west: 77.6, zoom: 14 } },
  { name: "city (z11)", q: { north: 13.2, south: 12.75, east: 77.85, west: 77.35, zoom: 11 } },
  { name: "state (z7)", q: { north: 18.5, south: 11.5, east: 78.6, west: 74, zoom: 7 } },
  { name: "city + filters", q: { north: 13.2, south: 12.75, east: 77.85, west: 77.35, zoom: 11, status: "SUBMITTED,IN_PROGRESS", category: "POTHOLE" } },
];

function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
}

async function main() {
  const total = await db.issue.count();
  console.log(`Issues in DB: ${total.toLocaleString()}  runs/case: ${RUNS}\n`);
  console.log("case                  mode       total   rows   bytes    p50ms  p95ms");
  for (const c of CASES) {
    const q = mapQuerySchema.parse(Object.fromEntries(Object.entries(c.q).map(([k, v]) => [k, String(v)])));
    await queryMap(db, q); // warm-up
    const times: number[] = [];
    let last = await queryMap(db, q);
    for (let i = 0; i < RUNS; i++) {
      const t = performance.now();
      last = await queryMap(db, q);
      times.push(performance.now() - t);
    }
    const rows = last.mode === "points" ? last.points.length : last.cells.length;
    const bytes = JSON.stringify(last).length;
    console.log(
      `${c.name.padEnd(21)} ${last.mode.padEnd(9)} ${String(last.total).padStart(6)} ${String(rows).padStart(6)} ${String(bytes).padStart(7)}  ${pct(times, 50).toFixed(1).padStart(6)} ${pct(times, 95).toFixed(1).padStart(6)}`,
    );
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
