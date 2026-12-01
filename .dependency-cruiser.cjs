/** @type {import('dependency-cruiser').IConfiguration} */
const ownPackage = "^((?:packages/(?:base|core)/[^/]+)|(?:apps/[^/]+))/";
const anyPackage = "^(?:packages/(?:base|core)/[^/]+|apps/[^/]+)/";
const packageEntry = "^packages/(?:base|core)/[^/]+/src/index.ts$";

module.exports = {
  forbidden: [
    {
      name: "base-must-not-depend-on-core-or-apps",
      comment:
        "Dependencies go one way: gates -> core -> base. Base is the lowest layer.",
      severity: "error",
      from: { path: "^packages/base/" },
      to: { path: ["^packages/core/", "^apps/"] },
    },
    {
      name: "core-must-not-depend-on-apps",
      comment: "Core is shared by gates and the worker; it cannot know them.",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: "^apps/" },
    },
    {
      name: "no-circular",
      comment: "No circular dependencies.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-deep-imports",
      comment:
        "Other packages are used only through their public entry (@ea/x). No deep paths, no relative paths leaving the package.",
      severity: "error",
      from: { path: ownPackage },
      to: { path: anyPackage, pathNot: ["^$1/", packageEntry] },
    },
    {
      name: "no-package-subpath-imports",
      comment: "Import @ea/x only, never @ea/x/src/... or any other subpath.",
      severity: "error",
      from: {},
      to: { path: "^@ea/[^/]+/" },
    },
    {
      name: "no-unresolvable-imports",
      comment:
        "Every import must resolve (declare workspace dependencies in package.json).",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-relative-imports-across-packages",
      comment:
        "Relative paths must not leave the current package, even to a package entry.",
      severity: "error",
      from: { path: ownPackage },
      to: { path: anyPackage, pathNot: "^$1/", dependencyTypes: ["local"] },
    },
    {
      name: "web-has-no-data-access",
      comment:
        "The web uses domain APIs. Direct database access, including administrative APIs, is forbidden.",
      severity: "error",
      from: { path: "^apps/web/" },
      to: {
        path: [
          "^packages/base/db/",
          "^@ea/db(?:/|$)",
          "(?:^|node_modules/)(?:drizzle-orm|pg|postgres|pg-boss)(?:/|$)",
        ],
      },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    parser: "swc",
    exclude: { path: "(^|/)(.next|dist|coverage)/|.test.ts$" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
  },
};
