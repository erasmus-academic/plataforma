import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const packagesDir = join(import.meta.dirname, "..", "packages");
const layers = ["base", "core"] as const;

const modules = layers.flatMap((layer) =>
  readdirSync(join(packagesDir, layer), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ layer, folder: entry.name })),
);

describe("module packages", () => {
  it("finds the expected number of modules", () => {
    expect(modules.filter((m) => m.layer === "base")).toHaveLength(6);
    expect(modules.filter((m) => m.layer === "core")).toHaveLength(9);
  });

  it.each(modules)(
    "$layer/$folder declares a matching moduleInfo",
    async ({ layer, folder }) => {
      const entry = join(packagesDir, layer, folder, "src", "index.ts");
      const { moduleInfo } = await import(pathToFileURL(entry).href);
      expect(moduleInfo).toEqual({ name: folder, layer });
    },
  );
});
