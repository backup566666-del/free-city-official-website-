import { createBotApiApp } from "./app.js";
import { createDiscordGuildLookup } from "./discord.js";
import { createFirestoreMemberStore, initFirestoreAdmin } from "./firebase.js";

const port = Number(process.env["PORT"] ?? 8080) || 8080;
const host = "0.0.0.0";

const { db, projectId, databaseId } = initFirestoreAdmin();
const store = createFirestoreMemberStore(db, projectId, databaseId);
const discord = createDiscordGuildLookup();
const app = createBotApiApp({ store, discord });

const server = app.listen(port, host, () => {
  console.log(
    `Free City Bot API listening on http://${host}:${port} (Firestore ${projectId}/${databaseId})`,
  );
});

function shutdown(signal: string) {
  console.log(`Received ${signal}; closing Free City Bot API server.`);
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
