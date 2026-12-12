import { compareExactCredits, sumExactCredits } from "./analysis-credits.ts";
import type { AnalysisEditionInput } from "./analysis-types.ts";

// The model compares subjects. Only the rule evaluator can attest to dates,
// teaching language and credit constraints. Check model prose before caching.
// These are lexical safeguards, not a semantic check of the cited evidence.
const deliveryLanguage =
  /^(?:espanol|castellano|ingles|frances|aleman|italiano|portugues|inglesa|catalan|english|spanish|french|german|italian|portuguese)\b/;
const subjectDelivery =
  /\b(?:docencia|ensenanza|clases?|curso|materia|asignatura|modulo|sesiones?|practicas?|course|classes?|lectures?|module) (?:(?:es|son|is|are|runs) )?(?:en|in) /g;

const administrativeTerms = [
  /\b(?:(?:\d+|un|one) (?:credit|credito)|credit requirement|requisito de (?:credito|idioma))\b/,
  /\b(?:unidades? (?:academicas?|de credito)|unidad (?:academica|de credito)|(?:academic|credit) units?)\b/,
  /\b(?:e *c *t *s|creditos|credits|credit hours?|credit load|carga (?:lectiva|minima|academica)|minimum (?:course )?load)\b/,
  /\b(?:semestres?|cuatrimestres?|trimestres?|semesters?|terms? (?:one|two|[12])|(?:first|second|spring|autumn|fall|winter|summer) term|academic (?:term|year)|curso academico)\b/,
  /\b(?:idioma|lengua) (?:vehicular|de (?:imparticion|docencia|ensenanza|instruccion))\b/,
  /\b(?:teaching language|language of (?:instruction|teaching|tuition|delivery)|medium of instruction)\b/,
  /\b(?:taught|delivered|offered)(?: [a-z]+){0,4} in\b/,
  /\b(?:imparten?|impartid[ao]s?|impartiran?|docencia|se (?:cursan?|ofrecen?|ofertan?|dictan?|dan?))(?: [a-z]+){0,4} en\b/,
  /\b(?:idioma|lengua|docencia|language|periodo|period) (?:(?:de la asignatura|del curso|del destino|of the course) )?(?:es|sera|is|will be|en|otono|primavera|anual|autumn|spring|fall|[12])\b/,
];

const teachingContext =
  /\b(?:docencia|clases?|asignaturas?|curs[oa]s?|modulos?|materias?|calendario|horario|movilidad|destino|se imparte|classes|course|subject|module|taught|teaching|mobility|schedule)\b/;
const calendarDate =
  /\b(?:de|desde|hasta|entre|en|a|del|durante|comienza|termina|in|from|through|until|to|during|starts|ends|this|next) (?:\d{1,2} (?:de )?)?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|otono|primavera|january|february|march|april|may|june|july|august|september|october|november|december|autumn|spring|fall)\b/;

const ruleSubject =
  /\b(?:periodos?|idiomas?|lenguas?|calendario|carga|tolerancia|margen|requisito linguistico|period|language|semester|workload|tolerance)\b/;
const ruleAssertion =
  /\b(?:cumpl\w*|compatibl\w*|incompatibl\w*|permitid\w*|admitid\w*|coincid\w*|suficiente|encaj\w*|confirm(?:a|an|ad[ao]s?)|acreditad\w*|valid[ao]s?|exigid\w*|satisfa\w*|dentro|fuera|meets?|matches?|confirmed|sufficient|within|required|satisfied|eligible|allowed)\b/;

export function isThematicWording(text: string): boolean {
  const normalized = text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\p{M}\p{Default_Ignorable_Code_Point}]/gu, "");
  if (/\b(?:idioma|language|periodo|period|docencia)\s*[:=]/.test(normalized))
    return false;
  const words = normalized
    .replace(/(\d)(?=[a-z])|([a-z])(?=\d)/g, "$& ")
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();
  if (administrativeTerms.some((pattern) => pattern.test(words))) return false;
  // An assertion must refer to a rule term in its own sentence. Keep
  // compound technical concepts distinct from the administrative terms.
  for (const sentence of normalized.split(/[.!?;。！？]/u)) {
    const clause = sentence.replace(/[^\p{L}\d]+/gu, " ").trim();
    if (teachingContext.test(clause) && calendarDate.test(clause)) return false;
    const wording = clause.replace(
      /\b(?:tolerancia a (?:fallos|errores)|fault tolerance|carga (?:electrica|electrostatica)|electric charge|periodo de oscilacion|period of oscillation|(?:formal|programming|natural) language|language matches (?:the )?grammar)\b/g,
      " ",
    );
    if (ruleSubject.test(wording) && ruleAssertion.test(wording)) return false;
  }
  for (const match of words.matchAll(subjectDelivery)) {
    if (deliveryLanguage.test(words.slice(match.index + match[0].length)))
      return false;
  }
  return true;
}

function matchesEctsTotal(
  amount: string,
  ids: readonly string[],
  editions: ReadonlyMap<string, AnalysisEditionInput>,
) {
  if (!ids.length) return false;
  const values: string[] = [];
  for (const id of ids) {
    const edition = editions.get(id);
    if (edition?.creditsSystem !== "ECTS") return false;
    values.push(edition.creditsValue);
  }
  return compareExactCredits(amount, sumExactCredits(values)) === 0;
}

// A difference can have the same magnitude as a total. Only accept a
// single topical coverage statement, never a comparison or a second clause.
const coveragePredicate =
  /^(?:el bloque|amb[ao]s(?: (?:materias|asignaturas|temarios|programas))?|las guias|los (?:dos )?(?:temarios|programas)) (?:cubren?|estudian?|analizan?|tratan?|coinciden en (?:el estudio|el tratamiento) de) /;
const simpleTopic =
  /^(?:(?:el|los|la|las) )?[a-z]+(?: [a-z]+)?(?: de [a-z]+(?: [a-z]+)?)?$/;

function normalizedWords(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");
}

function isSimpleCoverage(words: string, evidence: readonly string[]): boolean {
  const predicate = coveragePredicate.exec(words);
  if (!predicate) return false;
  const topics = words.slice(predicate[0].length).split(/ (?:y|e) /);
  // Only short nominal objects, with an explicit article for a second
  // topic. Do not infer the meaning of coordination or punctuation.
  return (
    topics.length <= 2 &&
    topics.every(
      (topic, index) =>
        (index === 0 || /^(?:el|los|la|las) /.test(topic)) &&
        simpleTopic.test(topic) &&
        !/\b(?:pero|aunque|que|si|sin|con|un[oa]?|otra?|origen|destino|total|suma|margen|tolerancia|ventaja|deficit|exceso|diferencia|mas|menos)\b/.test(
          topic,
        ) &&
        evidence.some((field) =>
          field.includes(` ${topic.replace(/^(?:el|los|la|las) /, "")} `),
        ),
    )
  );
}

// Remove a redundant trailing amount only if both disjoint sides attest
// to that exact ECTS total. All remaining prose still goes through the
// standard guard. Never edit quotedText or infer a unit conversion.
export function omitVerifiedCreditSuffixes(
  claims: readonly { rationale: string }[],
  originIds: readonly string[],
  destinationIds: readonly string[],
  origins: ReadonlyMap<string, AnalysisEditionInput>,
  destinations: ReadonlyMap<string, AnalysisEditionInput>,
): void {
  if (!originIds.length || !destinationIds.length) return;
  let evidence: string[] | undefined;
  for (const claim of claims) {
    const suffix =
      /\s+(?:en|con) ((?:0|[1-9]\d*)(?:[.,]\d{1,18})?) ECTS(\.?)$/i.exec(
        claim.rationale,
      );
    const amount = suffix?.[1]?.replace(",", ".");
    if (
      !suffix ||
      !amount ||
      !matchesEctsTotal(amount, originIds, origins) ||
      !matchesEctsTotal(amount, destinationIds, destinations)
    )
      continue;

    // Grammatical shape alone cannot distinguish another clause from a
    // topic. Require every object to occur in a single academic field of
    // a surviving edition. Neither other candidates nor rule text qualify.
    evidence ??= [
      ...originIds.map((id) => origins.get(id)),
      ...destinationIds.map((id) => destinations.get(id)),
    ]
      .flatMap((edition) => [
        edition?.title,
        edition?.contents,
        edition?.learningOutcomes,
      ])
      .filter((value): value is string => !!value)
      .map(
        (value) => ` ${normalizedWords(value).replace(/[^\p{L}\d]+/gu, " ")} `,
      );
    const topic = claim.rationale.slice(0, suffix.index);
    if (isSimpleCoverage(normalizedWords(topic), evidence)) {
      claim.rationale = topic + suffix[2];
    }
  }
}
