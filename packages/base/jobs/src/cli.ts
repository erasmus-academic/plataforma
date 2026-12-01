import { z } from "zod";
import { installJobsSchema } from "./index.ts";

// `pnpm db:migrate` runs this after the Drizzle migrations.
const adminUrl = z
  .url({ protocol: /^postgres(ql)?$/ })
  .safeParse(process.env.DATABASE_ADMIN_URL);
if (!adminUrl.success)
  throw new Error("DATABASE_ADMIN_URL must be a PostgreSQL URL");
await installJobsSchema(adminUrl.data);
console.log("jobs schema ready");
