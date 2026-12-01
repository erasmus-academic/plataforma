// Use the same HTTP(S) URL grammar in Zod and PostgreSQL. Internationalized
// hostnames use ASCII (Punycode). Userinfo and backslashes are disallowed.
const label = "[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const finalLabel = "[A-Za-z]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const ipv4Part = "(0|[1-9][0-9]?|1[0-9]{2}|2[0-4][0-9]|25[0-5])";
const port =
  "([0-9]{1,4}|[0-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])";

export const ruleSourceUrlPattern = [
  "^[Hh][Tt][Tt][Pp][Ss]?://((",
  label,
  "\\.)+",
  finalLabel,
  "|(",
  ipv4Part,
  "\\.){3}",
  ipv4Part,
  ")(:",
  port,
  ")?([/?#][^\\s\\\\]*)?$",
].join("");
