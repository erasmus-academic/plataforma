import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    main: "src/main.ts",
    "uam-pilot-batch": "src/commands/uam-pilot-batch.ts",
    "urjc-pilot-batch": "src/commands/urjc-pilot-batch.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node24",
  outDir: "dist",
  clean: true,
  splitting: false,
  // Workspace packages ship TypeScript sources, so they must be bundled.
  noExternal: [/^@ea\//],
  // Bundled CommonJS dependencies (pg) call require() for Node built-ins,
  // which an ES module does not define: provide it.
  banner: {
    js: "import { createRequire as __eaCreateRequire } from 'node:module'; const require = __eaCreateRequire(import.meta.url);",
  },
});
