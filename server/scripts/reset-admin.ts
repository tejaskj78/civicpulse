/**
 * Forgot the admin password? Run reset-admin.bat (or `npm run admin:reset`).
 * Shows the admin account(s), asks for a new password (typed hidden, twice),
 * and stores its scrypt hash. Works only against your own local database.
 *
 *   --generate   don't ask: create a random password and print it once
 *                (only when there is exactly one admin).
 */
import { randomInt } from "node:crypto";
import "dotenv/config";
import { createInterface } from "node:readline";
import { hashPassword } from "../src/auth.js";
import { createPrisma } from "../src/db.js";

const db = createPrisma(process.env.DATABASE_URL ?? "");

// One shared line reader, so input that arrives all at once (pasted or piped)
// is split between prompts instead of being swallowed by the first one.
const rl = createInterface({ input: process.stdin, terminal: false });
const lines = rl[Symbol.asyncIterator]();
async function nextLine(): Promise<string> {
  const r = await lines.next();
  if (r.done) throw new Error("No more input; nothing was changed.");
  return r.value.trim();
}

/** Reads one line; hides the characters when running in a real terminal. */
async function ask(question: string, hidden = false): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(question);
  if (!hidden || !stdin.isTTY) return nextLine();
  rl.pause();
  return new Promise((resolve) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          rl.resume();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          process.stdout.write("\nCancelled.\n");
          process.exit(1);
        }
        if (ch === "\u0008" || ch === "\u007f") {
          if (value.length) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
        } else if (ch >= " ") {
          value += ch;
          process.stdout.write("*");
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const admins = await db.user.findMany({ where: { role: "ADMIN" }, select: { id: true, name: true, email: true }, orderBy: { createdAt: "asc" } });
  let target: { id: string; name: string; email: string } | null = null;

  if (admins.length === 0) {
    console.log("There is no admin account yet. The next account created in the app becomes the admin.");
    const email = (await ask("Or type the email of an existing account to make it admin (Enter to quit): ")).toLowerCase();
    if (!email) return;
    const user = await db.user.findUnique({ where: { email }, select: { id: true, name: true, email: true } });
    if (!user) {
      console.log(`No account with the email ${email}.`);
      process.exitCode = 1;
      return;
    }
    await db.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
    target = user;
    console.log(`${user.name} (${user.email}) is now an admin.`);
  } else if (admins.length === 1) {
    target = admins[0]!;
    console.log(`Admin account: ${target.name}  <${target.email}>`);
  } else if (process.argv.includes("--generate")) {
    console.log("More than one admin account; run reset-admin.bat and pick one.");
    process.exitCode = 1;
    return;
  } else {
    console.log("Admin accounts:");
    admins.forEach((a, i) => console.log(`  ${i + 1}. ${a.name}  <${a.email}>`));
    const pick = Number(await ask(`Which one? (1-${admins.length}): `));
    target = admins[pick - 1] ?? null;
    if (!target) {
      console.log("Not a valid choice.");
      process.exitCode = 1;
      return;
    }
  }

  if (process.argv.includes("--generate")) {
    // Unambiguous characters only (no 0/O, 1/l/I), grouped for easy reading.
    const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const pw = Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("")).join("-");
    await db.user.update({ where: { id: target.id }, data: { passwordHash: await hashPassword(pw) } });
    console.log(`\nNew password for ${target.email}:\n\n    ${pw}\n`);
    console.log("Sign in at http://localhost:5180/#/login. To choose your own password later, run reset-admin.bat.");
    return;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const pw = await ask("New password (at least 8 characters): ", true);
    if (pw.length < 8) {
      console.log("Too short, try again.");
      continue;
    }
    const again = await ask("Type it again: ", true);
    if (pw !== again) {
      console.log("They don't match, try again.");
      continue;
    }
    await db.user.update({ where: { id: target.id }, data: { passwordHash: await hashPassword(pw) } });
    console.log(`\nDone. Sign in at http://localhost:5180/#/login with ${target.email} and your new password.`);
    return;
  }
  console.log("Password not changed.");
  process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => {
    rl.close();
    void db.$disconnect();
  });
