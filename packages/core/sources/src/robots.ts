export const DEFAULT_BOT_NAME = "ErasmusAcademicBot";
export const DEFAULT_USER_AGENT =
  "ErasmusAcademicBot/1.0 (+https://github.com/erasmus-academic/plataforma)";
/** Upper bound on Crawl-delay so a hostile robots.txt cannot stall a worker job. */
export const MAX_CRAWL_DELAY_SECONDS = 60;

export type RobotsRule = {
  allow: boolean;
  pattern: string;
};

export type RobotsGroup = {
  agents: string[];
  rules: RobotsRule[];
  crawlDelaySeconds: number | null;
};

export type ParsedRobots = {
  groups: RobotsGroup[];
};

export type RobotsEvaluation = {
  allowed: boolean;
  crawlDelaySeconds: number | null;
};

export type RobotsFetchStatus = "allowed" | "disallowed" | "missing" | "error";

export type CachedRobotsEntry = {
  status: "parsed" | "disallowed" | "missing" | "error";
  parsed: ParsedRobots | null;
  rawRules: string | null;
  checkedAt: Date;
};

function stripComment(line: string): string {
  const hash = line.indexOf("#");
  return (hash === -1 ? line : line.slice(0, hash)).trim();
}

/** Parses a robots.txt file into User-agent groups (RFC 9309). */
export function parseRobotsTxt(content: string): ParsedRobots {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let seenNonAgentDirective = false;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = stripComment(rawLine);
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (field === "user-agent") {
      if (!value) continue;
      if (!current || seenNonAgentDirective) {
        current = { agents: [], rules: [], crawlDelaySeconds: null };
        groups.push(current);
        seenNonAgentDirective = false;
      }
      current.agents.push(value.toLowerCase());
      continue;
    }

    if (!current) continue;
    seenNonAgentDirective = true;

    if (field === "allow" && value) {
      current.rules.push({ allow: true, pattern: value });
    } else if (field === "disallow") {
      // An empty Disallow directive explicitly allows everything.
      if (value) {
        current.rules.push({ allow: false, pattern: value });
      }
    } else if (field === "crawl-delay" && value) {
      const parsed = Number.parseFloat(value);
      if (Number.isFinite(parsed) && parsed > 0) {
        current.crawlDelaySeconds = Math.min(
          MAX_CRAWL_DELAY_SECONDS,
          Math.ceil(parsed),
        );
      }
    }
  }

  return { groups };
}

/**
 * Linear-time wildcard matcher for RFC 9309 `*` wildcards (ReDoS-free).
 */
function matchWildcardFull(pattern: string, target: string): boolean {
  let pi = 0;
  let ti = 0;
  let starPi = -1;
  let starTi = 0;

  while (ti < target.length) {
    if (pi < pattern.length && pattern[pi] === "*") {
      starPi = pi;
      starTi = ti;
      pi++;
    } else if (pi < pattern.length && pattern[pi] === target[ti]) {
      pi++;
      ti++;
    } else if (starPi !== -1) {
      pi = starPi + 1;
      starTi++;
      ti = starTi;
    } else {
      return false;
    }
  }

  while (pi < pattern.length && pattern[pi] === "*") {
    pi++;
  }
  return pi === pattern.length;
}

function patternMatches(pattern: string, target: string): boolean {
  const anchoredEnd = pattern.endsWith("$");
  const core = anchoredEnd ? pattern.slice(0, -1) : `${pattern}*`;
  return matchWildcardFull(core, target);
}

/**
 * Evaluates a path (with optional query string) against parsed robots.txt
 * rules for `botName`. Specific user-agent groups take precedence over `*`,
 * longest matching pattern wins, and `Allow` wins ties over `Disallow`.
 */
export function evaluateRobots(
  parsed: ParsedRobots,
  pathAndQuery: string,
  botName: string = DEFAULT_BOT_NAME,
): RobotsEvaluation {
  const token = botName.toLowerCase();
  const specific = parsed.groups.filter((group) =>
    group.agents.some((agent) => agent !== "*" && token.startsWith(agent)),
  );
  const matching =
    specific.length > 0
      ? specific
      : parsed.groups.filter((group) => group.agents.includes("*"));

  if (matching.length === 0) {
    return { allowed: true, crawlDelaySeconds: null };
  }

  let bestLength = -1;
  let bestAllow = true;
  let crawlDelaySeconds: number | null = null;

  for (const group of matching) {
    if (
      group.crawlDelaySeconds !== null &&
      (crawlDelaySeconds === null ||
        group.crawlDelaySeconds > crawlDelaySeconds)
    ) {
      crawlDelaySeconds = group.crawlDelaySeconds;
    }
    for (const rule of group.rules) {
      if (!patternMatches(rule.pattern, pathAndQuery)) continue;
      const length = rule.pattern.length;
      if (length > bestLength || (length === bestLength && rule.allow)) {
        bestLength = length;
        bestAllow = rule.allow;
      }
    }
  }

  return { allowed: bestAllow, crawlDelaySeconds };
}

/**
 * Detects soft-404 HTML responses served on `/robots.txt` (e.g. a 302 redirect
 * to `/NotFound` returning HTTP 200 HTML, documented in DOMINIO §5.2).
 */
export function isSoft404RobotsResponse(input: {
  status: number;
  finalUrl: string;
  contentType: string | null;
  body: string;
}): boolean {
  if (input.status === 404 || input.status === 410) return true;
  const contentType = input.contentType?.toLowerCase() ?? "";
  if (contentType.includes("text/html") || contentType.includes("xhtml")) {
    return true;
  }
  const head = input.body.trimStart().slice(0, 256).toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) {
    return true;
  }
  try {
    const pathname = new URL(input.finalUrl).pathname.toLowerCase();
    if (!pathname.endsWith("/robots.txt")) return true;
  } catch {
    // Ignore malformed finalUrl and fall back to status/content checks.
  }
  return false;
}

export const DEFAULT_ROBOTS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export class RobotsCache {
  private readonly entries = new Map<string, CachedRobotsEntry>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: { ttlMs?: number; now?: () => number } = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_ROBOTS_CACHE_TTL_MS;
    this.now = options.now ?? (() => Date.now());
  }

  get(origin: string): CachedRobotsEntry | null {
    const entry = this.entries.get(origin);
    if (!entry) return null;
    if (this.now() - entry.checkedAt.getTime() >= this.ttlMs) {
      this.entries.delete(origin);
      return null;
    }
    return entry;
  }

  set(origin: string, entry: CachedRobotsEntry): void {
    this.entries.set(origin, entry);
  }

  clear(): void {
    this.entries.clear();
  }
}
