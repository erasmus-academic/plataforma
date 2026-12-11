import { readFile } from "node:fs/promises";
import { closeDb } from "@ea/db";
import { reportDestinationCoverage } from "@ea/sources";

const [path, ...extra] = process.argv.slice(2);
if (!path || extra.length) {
  process.stderr.write(
    "Uso: pnpm sources:destination-coverage <manifiesto.json>\n",
  );
  process.exitCode = 1;
} else {
  try {
    const report = await reportDestinationCoverage(
      JSON.parse(await readFile(path, "utf8")),
    );
    process.stdout.write(`${JSON.stringify(report)}\n`);
  } catch {
    process.stderr.write(
      "No se pudo comprobar el inventario de destino. Revisa el manifiesto y la conexión.\n",
    );
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
