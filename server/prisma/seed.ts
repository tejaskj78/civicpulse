/**
 *   npm run db:seed        Creates the default departments only. Safe to run
 *                          any time; this is what start.bat runs.
 *   npm run db:seed:demo   ALSO adds synthetic complaints around Bengaluru, for
 *                          load tests / automated tests only. Never on a real
 *                          install (refused when NODE_ENV=production).
 *                          SEED_COUNT=100000 npm run db:seed:demo for a stress test.
 */
import "dotenv/config";
import { createPrisma } from "../src/db.js";
import { CATEGORY_DEPARTMENT, DEFAULT_DEPARTMENTS } from "../src/departments.js";
import { IssueCategory, IssueSeverity, IssueStatus, UserRole } from "../src/generated/prisma/client.js";

const DEMO = process.argv.includes("--demo");
if (DEMO && process.env.NODE_ENV === "production") {
  console.error("Refusing to add demo complaints to a production database.");
  process.exit(1);
}

const db = createPrisma(process.env.DATABASE_URL ?? "");
const COUNT = Number(process.env.SEED_COUNT ?? 1500);

// Neighbourhood centres used to make the data look clustered like real reports.
const HOTSPOTS: [string, number, number][] = [
  ["Koramangala", 12.9352, 77.6245],
  ["Indiranagar", 12.9784, 77.6408],
  ["Jayanagar", 12.925, 77.5938],
  ["Whitefield", 12.9698, 77.75],
  ["Malleshwaram", 13.0031, 77.5643],
  ["Yelahanka", 13.1007, 77.5963],
  ["HSR Layout", 12.9116, 77.6474],
  ["Rajajinagar", 12.9915, 77.5525],
  ["Electronic City", 12.8452, 77.6602],
  ["Hebbal", 13.0358, 77.597],
  ["Banashankari", 12.9255, 77.5468],
  ["Marathahalli", 12.9569, 77.7011],
];


const TITLES: Record<IssueCategory, string[]> = {
  POTHOLE: ["Deep pothole on main road", "Cluster of potholes near junction", "Pothole causing two-wheeler skids"],
  GARBAGE: ["Garbage not collected for a week", "Overflowing community bin", "Waste dumped on footpath"],
  WATER_LEAKAGE: ["Pipeline leaking onto road", "Water main burst", "Continuous leak from valve chamber"],
  STREETLIGHT: ["Streetlight not working", "Row of lights off at night", "Flickering streetlight"],
  DRAINAGE: ["Blocked drain flooding road", "Open drain cover", "Sewage overflow after rain"],
  TRAFFIC_SIGNAL: ["Signal stuck on red", "Traffic light not working", "Pedestrian signal broken"],
  PUBLIC_INFRASTRUCTURE: ["Broken footpath slabs", "Damaged bus shelter", "Collapsed compound wall"],
  OTHER: ["Fallen tree branch", "Illegal hoarding", "Stray cattle on road"],
};

const STATUS_WEIGHTS: [IssueStatus, number][] = [
  ["SUBMITTED", 25],
  ["UNDER_REVIEW", 15],
  ["ASSIGNED", 15],
  ["IN_PROGRESS", 15],
  ["RESOLVED", 25],
  ["REJECTED", 5],
];
const SEVERITY_WEIGHTS: [IssueSeverity, number][] = [
  ["LOW", 30],
  ["MEDIUM", 40],
  ["HIGH", 22],
  ["CRITICAL", 8],
];

function weighted<T>(items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [v, w] of items) if ((r -= w) <= 0) return v;
  return items[0]![0];
}
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
/** Box–Muller gaussian. */
function gauss(): number {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}

async function main() {
  const depts = await Promise.all(
    DEFAULT_DEPARTMENTS.map((name) => db.department.upsert({ where: { name }, update: {}, create: { name } })),
  );
  const deptByName = new Map(depts.map((d) => [d.name, d.id]));
  console.log(`Departments ready (${depts.length}).`);
  if (!DEMO) return;

  const citizen = await db.user.upsert({
    where: { email: "citizen@civicpulse.dev" },
    update: {},
    create: { email: "citizen@civicpulse.dev", name: "Demo Citizen", role: UserRole.CITIZEN },
  });
  await db.user.upsert({
    where: { email: "official@civicpulse.dev" },
    update: {},
    create: { email: "official@civicpulse.dev", name: "Demo Official", role: UserRole.OFFICIAL },
  });

  const categories = Object.values(IssueCategory);
  const now = Date.now();
  const BATCH = 2000;
  let made = 0;
  while (made < COUNT) {
    const size = Math.min(BATCH, COUNT - made);
    const data = Array.from({ length: size }, () => {
      const [area, lat0, lng0] = pick(HOTSPOTS);
      const spread = Math.random() < 0.8 ? 0.012 : 0.05;
      const category = pick(categories);
      const createdAt = new Date(now - Math.floor(Math.random() * 120 * 86_400_000));
      const status = weighted(STATUS_WEIGHTS);
      const resolvedAt = status === "RESOLVED" ? new Date(Math.min(now, createdAt.getTime() + Math.floor(Math.random() * 14 * 86_400_000))) : null;
      return {
        title: pick(TITLES[category]),
        description: `Reported by a resident in ${area}. Synthetic development data.`,
        category,
        status,
        resolvedAt,
        severity: weighted(SEVERITY_WEIGHTS),
        latitude: lat0 + gauss() * spread,
        longitude: lng0 + gauss() * spread,
        address: `${area}, Bengaluru, Karnataka`,
        supportCount: Math.floor(Math.random() ** 3 * 120),
        createdAt,
        updatedAt: createdAt,
        departmentId: deptByName.get(CATEGORY_DEPARTMENT[category])!,
        reporterId: citizen.id,
      };
    });
    await db.issue.createMany({ data });
    made += size;
    process.stdout.write(`\rSeeded ${made}/${COUNT} issues`);
  }
  console.log("\nDone (demo data). Remove it with: npm run db:remove-demo");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
