// The model compares subjects. Only the rule evaluator can attest to dates,
// teaching language and credit constraints. Check model prose before caching.
// These are lexical safeguards, not a semantic check of the cited evidence.
const deliveryLanguage =
  /^(?:espanol|castellano|ingles|frances|aleman|italiano|portugues|inglesa|catalan|english|spanish|french|german|italian|portuguese)\b/;
const subjectDelivery =
  /\b(?:docencia|ensenanza|clases?|curso|materia|asignatura|modulo|sesiones?|practicas?|course|classes?|lectures?|module) (?:(?:es|son|is|are|runs) )?(?:en|in) /g;

const administrativeTerms = [
  /\b(?:(?:\d+|un|one) (?:credit|credito)|credit requirement|requisito de (?:credito|idioma))\b/,
  /\b(?:e *c *t *s|creditos|credits|credit hours?|credit load|carga (?:lectiva|minima|academica)|minimum (?:course )?load)\b/,
  /\b(?:semestres?|cuatrimestres?|trimestres?|semesters?|terms? (?:one|two|[12])|(?:first|second|spring|autumn|fall|winter|summer) term|academic (?:term|year)|curso academico)\b/,
  /\b(?:idioma|lengua) (?:vehicular|de (?:imparticion|docencia|ensenanza|instruccion))\b/,
  /\b(?:teaching language|language of (?:instruction|teaching|tuition|delivery)|medium of instruction|taught in|delivered in|offered in)\b/,
  /\b(?:imparten?|impartid[ao]s?|impartiran?|docencia|se (?:cursan?|ofrecen?|ofertan?|dictan?|dan?)) en\b/,
  /\b(?:idioma|lengua|docencia|language|periodo|period) (?:(?:de la asignatura|del curso|del destino|of the course) )?(?:es|sera|is|will be|en|otono|primavera|anual|autumn|spring|fall|[12])\b/,
];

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
  if (ruleSubject.test(words) && ruleAssertion.test(words)) return false;
  for (const match of words.matchAll(subjectDelivery)) {
    if (deliveryLanguage.test(words.slice(match.index + match[0].length)))
      return false;
  }
  return true;
}
