import { closeDb, runMigrations } from "./index.ts";

try {
  await runMigrations();
  console.log("migrations applied");
} finally {
  await closeDb();
}
