import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const rootDir = join(import.meta.dirname, "..");
const workflowsDir = join(rootDir, ".github", "workflows");

const workflowFiles = readdirSync(workflowsDir)
  .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
  .sort();

const pinnedActionPattern = /^[^@\s]+@[0-9a-f]{40}\s+#\s+v\d+/;

describe("GitHub Actions security (S-12)", () => {
  it("finds workflow files to check", () => {
    expect(workflowFiles.length).toBeGreaterThan(0);
  });

  it.each(workflowFiles)(
    "%s pins every action to a full commit SHA with a version comment",
    (file) => {
      const content = readFileSync(join(workflowsDir, file), "utf8");
      const usesValues = content
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => !line.startsWith("#"))
        .map((line) => line.match(/^(?:-\s+)?uses:\s*(.+)$/)?.[1]?.trim())
        .filter((value): value is string => Boolean(value))
        .filter((value) => !value.startsWith("./"));

      expect(usesValues.length).toBeGreaterThan(0);
      for (const value of usesValues) {
        expect(value, `unpinned action in ${file}: ${value}`).toMatch(
          pinnedActionPattern,
        );
      }
    },
  );

  it("configures Dependabot for GitHub Actions, npm and Docker", () => {
    const config = readFileSync(
      join(rootDir, ".github", "dependabot.yml"),
      "utf8",
    );
    expect(config).toContain('package-ecosystem: "github-actions"');
    expect(config).toContain('package-ecosystem: "npm"');
    expect(config).toContain('package-ecosystem: "docker"');
  });
});
