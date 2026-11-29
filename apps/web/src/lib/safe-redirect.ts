export const DEFAULT_NEXT_PATH = "/estudiante";

// Control characters: URL parsers strip tab and newline, which could turn
// "/<tab>/host" into "//host". Backslashes: browsers read them as slashes.
// biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
const FORBIDDEN_CHARACTERS = /[\u0000-\u001f\u007f\\]/;

/**
 * Returns `value` only if it is a local path that cannot leave the site, and
 * the default landing path otherwise. Accepted: a single leading `/` not
 * followed by another `/`, with no backslashes or control characters.
 * Everything else (`//host`, `/\host`, `https://host`, `javascript:`,
 * relative paths, non-strings) falls back to the default.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_NEXT_PATH;
  if (!value.startsWith("/") || value.startsWith("//")) {
    return DEFAULT_NEXT_PATH;
  }
  if (FORBIDDEN_CHARACTERS.test(value)) return DEFAULT_NEXT_PATH;
  return value;
}
