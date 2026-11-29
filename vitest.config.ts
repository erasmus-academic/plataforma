import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "web",
          root: "apps/web",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "worker",
          root: "apps/worker",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "packages",
          root: "packages",
          environment: "node",
          include: ["*/*/src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "workspace",
          root: "tests",
          environment: "node",
          // tests/integration needs PostgreSQL: see vitest.integration.config.ts.
          include: ["*.test.ts"],
        },
      },
    ],
  },
});
