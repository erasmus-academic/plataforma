import { readFile } from "node:fs/promises";
import {
  createSyntheticEvaluationFixture,
  formatEvaluationGateReport,
  parseEvaluationSuiteJson,
  parsePublicEvaluationCsv,
  runEvaluationGate,
} from "@ea/engine";
import { parseEvalEngineArgs } from "./eval-engine-args.ts";

const options = parseEvalEngineArgs(process.argv.slice(2));

if (options.validateCsvPath) {
  const rawCsv = await readFile(options.validateCsvPath, "utf8");
  const rows = parsePublicEvaluationCsv(rawCsv);
  const counts = { equivalente: 0, parcial: 0, no: 0 };
  for (const row of rows) {
    counts[row.label] += 1;
  }
  const summary = {
    valid: true,
    totalPairs: rows.length,
    counts,
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  process.exit(0);
}

const fixture = createSyntheticEvaluationFixture();
const scenarios = options.suitePath
  ? parseEvaluationSuiteJson(await readFile(options.suitePath, "utf8"))
  : fixture.scenarios;

const aiPort = fixture.createDeterministicAiPort({
  enabled: !options.aiDisabled,
});

const report = await runEvaluationGate({
  scenarios,
  aiPort,
  kValues: options.kValues,
  primaryK: options.primaryK,
  minRecallAtK: options.minRecallAtK,
  maxP95LatencyMs: options.maxP95LatencyMs,
  baseLayerThresholds: {
    equivalenteMin: 0.2,
    parcialMin: 0.05,
  },
});

if (options.json) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  process.stdout.write(`${formatEvaluationGateReport(report)}\n`);
}

if (!report.passed) {
  process.exit(1);
}
