export const moduleInfo = { name: "institutions", layer: "core" } as const;

export {
  type EntryKind,
  type EntryRecord,
  listEntries,
  type SaveResult,
  saveEntry,
} from "./registry.ts";
export { type RuleType, ruleTypes } from "./rule-parameters.ts";
export { listRules, type RuleRecord, saveRule } from "./rules.ts";
