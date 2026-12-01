import { join } from "node:path";
import { defineConfig } from "vitest/config";

// Integration tests need PostgreSQL. They never touch the development
// database: the database name is always replaced by "ea_test".
try {
  process.loadEnvFile(".env");
} catch {
  // No .env (e.g. CI): variables come from the environment.
}

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) {
  throw new Error(
    "DATABASE_URL is required for integration tests (see .env.example)",
  );
}
const testUrl = new URL(baseUrl);
testUrl.pathname = "/ea_test";

const testEnv = {
  DATABASE_URL: testUrl.toString(),
  BETTER_AUTH_SECRET:
    process.env.BETTER_AUTH_SECRET ??
    "integration-test-secret-0123456789abcdef",
  BETTER_AUTH_URL: "http://localhost:3000",
  NODE_ENV: "test",
  EMAIL_TRANSPORT: "file",
  EMAIL_OUTBOX_FILE: join(import.meta.dirname, ".tmp", "test-outbox.jsonl"),
};
// Set here so globalSetup and the test workers see the same values.
Object.assign(process.env, testEnv);

const alias = (layer: "base" | "core", name: string) => ({
  find: `@ea/${name}`,
  replacement: join(
    import.meta.dirname,
    "packages",
    layer,
    name,
    "src",
    "index.ts",
  ),
});

export default defineConfig({
  resolve: {
    alias: [
      ...(
        ["db", "audit", "notifications", "identity", "jobs", "files"] as const
      ).map((name) => alias("base", name)),
      alias("core", "sources"),
    ],
  },
  test: {
    name: "integration",
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/global-setup.ts"],
    // One shared database: run files one after another.
    fileParallelism: false,
    testTimeout: 30_000,
    env: testEnv,
  },
});
