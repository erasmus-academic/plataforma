import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts"],
  format: ["esm"],
  platform: "node",
  target: "node24",
  outDir: "dist",
  clean: true,
  // Workspace packages ship TypeScript sources, so they must be bundled.
  noExternal: [/^@ea\//],
});
