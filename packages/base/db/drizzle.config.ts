import { defineConfig } from "drizzle-kit";

// Each module owns its schema file. They are referenced by path here, never
// imported through package entries, so tables stay private to their module.
export default defineConfig({
  dialect: "postgresql",
  schema: [
    "../audit/src/schema.ts",
    "../identity/src/schema.ts",
    "../ai-port/src/schema.ts",
    "../../core/sources/src/schema.ts",
    "../../core/institutions/src/schema.ts",
    "../../core/catalog/src/schema.ts",
    "../../core/mobility/src/schema.ts",
    "../../core/memory/src/schema.ts",
    "../../core/engine/src/schema.ts",
  ],
  out: "./migrations",
});
