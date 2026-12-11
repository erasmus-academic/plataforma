import {
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { collectUamInventory, type UamInventory } from "@ea/sources";

const help = `Uso:
  pnpm --filter @ea/worker exec tsx src/commands/uam-inventory.ts \\
    --academic-year 2026-27 --output-dir /ruta/privada [--admissions-url URL] [--catalog-only]

Genera inventory.json y manifest.json. Reanuda desde inventory.json si existe.
--catalog-only registra el directorio, las fichas y las referencias sin abrir listados de SIGMA.
`;

function outputDirectory(argument: string): string {
  const repository = resolve(import.meta.dirname, "../../../..");
  const resolved = resolve(argument);
  const inside = (location: string) => {
    const path = relative(repository, location);
    return path === "" || (!isAbsolute(path) && !path.startsWith(".."));
  };
  if (inside(resolved))
    throw new Error("El directorio debe quedar fuera del repositorio");
  mkdirSync(resolved, { recursive: true, mode: 0o700 });
  const location = realpathSync(resolved);
  if (inside(location))
    throw new Error("El directorio debe quedar fuera del repositorio");
  if ((statSync(location).mode & 0o077) !== 0) {
    throw new Error("El directorio de salida debe ser privado (modo 0700)");
  }
  return location;
}

async function main() {
  const { values } = parseArgs({
    options: {
      help: { type: "boolean", short: "h" },
      "academic-year": { type: "string" },
      "output-dir": { type: "string" },
      "admissions-url": { type: "string" },
      "catalog-only": { type: "boolean" },
    },
  });
  if (values.help) {
    process.stdout.write(help);
    return;
  }
  const year = values["academic-year"] ?? "";
  if (
    !/^\d{4}-\d{2}$/.test(year) ||
    String(Number(year.slice(0, 4)) + 1).slice(-2) !== year.slice(-2)
  )
    throw new Error(
      "--academic-year requiere un curso consecutivo en formato AAAA-AA",
    );
  if (!values["output-dir"]) throw new Error("--output-dir es obligatorio");
  const base = outputDirectory(values["output-dir"]);
  const inventory = join(base, "inventory.json");
  let existing: UamInventory | undefined;
  try {
    existing = JSON.parse(readFileSync(inventory, "utf8")) as UamInventory;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const writeJson = (dest: string, value: unknown) => {
    const region = join(
      dirname(dest),
      `.${process.pid}-${dest.split("/").at(-1)}.tmp`,
    );
    writeFileSync(region, `${JSON.stringify(value, null, 2)}\n`, {
      mode: 0o600,
    });
    renameSync(region, dest);
  };
  const persist = (state: UamInventory) => {
    writeJson(inventory, state);
    writeJson(join(base, "manifest.json"), { version: 1, plans: state.plans });
  };
  const result = await collectUamInventory({
    academicYear: year,
    existing,
    admissionsUrl: values["admissions-url"],
    catalogOnly: values["catalog-only"],
    persist,
  });
  persist(result);
  process.stdout.write(
    `${JSON.stringify({
      academicYear: result.academicYear,
      programs: result.programs.length,
      admissionsEntries: result.admissions?.offerings.length ?? null,
      plans: result.plans.length,
      discoveredGuides: result.plans.reduce(
        (count, plan) => count + plan.guides.length,
        0,
      ),
      incidents: result.plans.reduce(
        (count, plan) => count + plan.incidents.length,
        0,
      ),
    })}\n`,
  );
}

try {
  await main();
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : "Error de inventario UAM"}\n`,
  );
  process.exitCode = 1;
}
