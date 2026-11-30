import { installJobsSchema } from "./index.ts";

// `pnpm db:migrate` runs this after the Drizzle migrations.
await installJobsSchema();
console.log("jobs schema ready");
