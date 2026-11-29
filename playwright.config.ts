import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run a production build of the web app against a dedicated
// database ("ea_e2e", recreated on every run). They never touch the
// development database: the database name is always replaced.
try {
  process.loadEnvFile(".env");
} catch {
  // No .env (e.g. CI): variables come from the environment.
}

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) {
  throw new Error("DATABASE_URL is required for e2e tests (see .env.example)");
}
const e2eUrl = new URL(baseUrl);
e2eUrl.pathname = "/ea_e2e";

const PORT = 3100;

// Set here so the web server, global setup and the test workers all see the
// same values. Emails go to a file the tests read; all addresses used in the
// tests are fictitious (@example.test).
Object.assign(process.env, {
  DATABASE_URL: e2eUrl.toString(),
  BETTER_AUTH_SECRET:
    process.env.BETTER_AUTH_SECRET ?? "e2e-test-secret-0123456789abcdef01234",
  BETTER_AUTH_URL: `http://localhost:${PORT}`,
  EMAIL_TRANSPORT: "file",
  EMAIL_OUTBOX_FILE: join(import.meta.dirname, ".tmp", "e2e-outbox.jsonl"),
});

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./tests/e2e/global-setup.ts",
  // One shared database and one server: keep the run deterministic.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "es-ES",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], channel: "chromium" },
    },
  ],
  webServer: {
    command: "node tests/e2e/start-web.mjs",
    url: `http://localhost:${PORT}/api/health`,
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    env: { PORT: String(PORT) },
  },
});
