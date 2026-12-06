/**
 * Deletes demo/test data from a database: synthetic seed complaints, the
 * simulator's and automated tests' complaints, and the passwordless dev
 * accounts (citizen@civicpulse.dev, official@civicpulse.dev). Real accounts
 * and real complaints are not touched. Safe to run repeatedly.
 *   npm run db:remove-demo
 */
import "dotenv/config";
import { createPrisma } from "../src/db.js";

const db = createPrisma(process.env.DATABASE_URL ?? "");
const DEV_EMAILS = ["citizen@civicpulse.dev", "official@civicpulse.dev"];

async function main() {
  const issues = await db.issue.deleteMany({
    where: {
      OR: [
        { description: { contains: "Synthetic development data." } },
        { description: { startsWith: "Created by scripts/simulate.ts" } },
        { reporter: { email: { in: DEV_EMAILS } } },
      ],
    },
  });
  const users = await db.user.deleteMany({ where: { email: { in: DEV_EMAILS }, passwordHash: null } });
  console.log(`Removed ${issues.count} demo complaints and ${users.count} dev accounts.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
