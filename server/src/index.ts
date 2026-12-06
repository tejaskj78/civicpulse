import { createServer } from "node:http";
import { createApp } from "./app.js";
import { assertProductionConfig, config } from "./config.js";
import { createPrisma } from "./db.js";
import { attachRealtime, type IssueEvents } from "./realtime.js";

assertProductionConfig();

const db = createPrisma(config.databaseUrl);

// The app needs the event emitter and Socket.IO needs the HTTP server,
// so wire them through a small forwarding object.
const events: IssueEvents = {
  emitIssueCreated: (p) => realtime.events.emitIssueCreated(p),
  emitIssueUpdated: (p, c) => realtime.events.emitIssueUpdated(p, c),
};
const app = createApp(db, events);
const http = createServer(app);
const realtime = attachRealtime(http);

http.listen(config.port, () => {
  console.log(`CivicPulse API listening on http://localhost:${config.port}`);
});

async function shutdown() {
  await realtime.io.close();
  await db.$disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
