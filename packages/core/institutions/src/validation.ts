import { z } from "zod";
import { ruleParameters } from "./rule-parameters.ts";
import { ruleSourceUrlPattern } from "./rule-source.ts";

const title = z.string().trim().min(1).max(200);
const code = z.string().trim().min(1).max(80);
const uuid = z.uuid();
const webUrl = z
  .string()
  .trim()
  .max(2048)
  .regex(/^https?:\/\/[^\s]+$/i)
  .pipe(z.url({ protocol: /^https?$/ }))
  .refine((value) => {
    const url = URL.parse(value);
    return (
      url !== null && Boolean(url.hostname) && !url.username && !url.password
    );
  });

function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) =>
      value === undefined || (typeof value === "string" && !value.trim())
        ? null
        : value,
    schema.nullable(),
  );
}

const source = {
  sourceUrl: webUrl,
  sourceQuote: z.string().trim().min(1).max(4000),
};

const validity = {
  validFrom: z.iso.date(),
  validUntil: optional(z.iso.date()),
};

function datesInOrder(entry: { validFrom: string; validUntil: string | null }) {
  return entry.validUntil === null || entry.validUntil >= entry.validFrom;
}

const academicYear = z
  .string()
  .trim()
  .regex(/^[1-9]\d{3}-\d{2}$/)
  .refine(
    (year) => (Number(year.slice(0, 4)) + 1) % 100 === Number(year.slice(5)),
  );

export const entryId = uuid;

export const ruleEvidence = z.object({
  ...source,
  sourceUrl: webUrl.refine((value) =>
    new RegExp(ruleSourceUrlPattern).test(value),
  ),
});

export const ruleScope = z.object({
  institutionId: uuid,
  centreId: optional(uuid),
  degreeId: optional(uuid),
  studyPlanId: optional(uuid),
});

export const ruleInput = z.intersection(
  ruleParameters,
  ruleEvidence
    .extend({
      ...validity,
      status: z.enum(["draft", "published"]),
    })
    .refine(datesInOrder, { path: ["validUntil"] }),
);

export const entryInput = {
  institution: z.object({
    ...source,
    code,
    name: title,
    country: title,
    website: webUrl,
    erasmusCode: optional(code),
  }),
  centre: z.object({ ...source, institutionId: uuid, name: title }),
  degree: z.object({
    ...source,
    institutionId: uuid,
    centreId: optional(uuid),
    name: title,
    level: title,
  }),
  studyPlan: z
    .object({
      ...source,
      ...validity,
      degreeId: uuid,
      code,
    })
    .refine(datesInOrder, { path: ["validUntil"] }),
  planCohort: z.object({ ...source, studyPlanId: uuid, academicYear }),
  vocabularyTerm: z
    .object({
      ...source,
      ...validity,
      institutionId: uuid,
      key: code,
      label: title,
      scope: title,
    })
    .refine(datesInOrder, { path: ["validUntil"] }),
};
