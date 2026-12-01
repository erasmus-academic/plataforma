import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class InvalidSourceUrlError extends Error {
  override name = "InvalidSourceUrlError";
  constructor(message = "source url must be a valid public http or https URL") {
    super(message);
  }
}

export class UnsafeFetchTargetError extends Error {
  override name = "UnsafeFetchTargetError";
  constructor(message = "fetch target resolves to a private or reserved host") {
    super(message);
  }
}

export class BlockedFetchHostError extends UnsafeFetchTargetError {
  override name = "BlockedFetchHostError";
  readonly host: string;

  constructor(host: string) {
    super(`fetch target host "${host}" is explicitly blocked`);
    this.host = host;
  }
}

export type UrlSafetyOptions = {
  /**
   * Explicitly allows loopback and private network targets (for local
   * simulated-server tests only; defaults to `false`).
   */
  allowPrivateAddresses?: boolean;
  /**
   * Optional list of hostnames that must never be contacted (fail-closed on
   * both initial URLs and redirects, even when `allowPrivateAddresses` is set).
   */
  blockedHosts?: readonly string[];
};

export type DnsLookupFn = (hostname: string) => Promise<string[]>;

export async function defaultDnsLookup(hostname: string): Promise<string[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => Number(part));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums as [number, number, number, number];
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true;
  const [a, b, c] = octets;

  // 0.0.0.0/8 (unspecified / this network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC 1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (CGNAT, RFC 6598)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC 1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments) & 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // 192.168.0.0/16 (RFC 1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking) & 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) {
    return true;
  }
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved / broadcast)
  if (a >= 224) return true;

  return false;
}

function expandIpv6Groups(raw: string): number[] | null {
  const withoutZone = raw.split("%")[0]?.toLowerCase() ?? "";
  if (!withoutZone) return null;

  // Handle dotted-quad IPv4 suffix (e.g. ::ffff:127.0.0.1)
  let normalized = withoutZone;
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes(".")) {
    const octets = parseIpv4Octets(normalized.slice(lastColon + 1));
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  const parsePart = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(":");
    const values: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      values.push(Number.parseInt(token, 16));
    }
    return values;
  };

  const left = parsePart(halves[0] ?? "");
  const right = halves.length === 2 ? parsePart(halves[1] ?? "") : [];
  if (!left || !right) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const groups = expandIpv6Groups(ip);
  if (!groups) return true;

  const allZeroExceptLast =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0;

  // :: (unspecified) and ::1 (loopback)
  if (allZeroExceptLast && (groups[7] === 0 || groups[7] === 1)) {
    return true;
  }

  // IPv4-mapped IPv6 ::ffff:0:0/96 -> inspect embedded IPv4
  const isIpv4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (isIpv4Mapped) {
    const g6 = groups[6] ?? 0;
    const g7 = groups[7] ?? 0;
    const embeddedIpv4 = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
    return isPrivateOrReservedIpv4(embeddedIpv4);
  }

  // 64:ff9b::/96 (NAT64 well-known prefix -> embedded IPv4)
  if (
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0
  ) {
    const g6 = groups[6] ?? 0;
    const g7 = groups[7] ?? 0;
    const embeddedIpv4 = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
    return isPrivateOrReservedIpv4(embeddedIpv4);
  }

  const first = groups[0] ?? 0;
  // fc00::/7 (Unique Local Addresses)
  if ((first & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local) and fec0::/10 (deprecated site-local)
  if ((first & 0xffc0) === 0xfe80 || (first & 0xffc0) === 0xfec0) return true;
  // ff00::/8 (multicast)
  if ((first & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (documentation)
  if (first === 0x2001 && groups[1] === 0x0db8) return true;

  return false;
}

/** Returns true when `address` is a loopback, private, link-local or reserved IP. */
export function isPrivateOrReservedIp(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, "");
  const version = isIP(bare);
  if (version === 4) return isPrivateOrReservedIpv4(bare);
  if (version === 6) return isPrivateOrReservedIpv6(bare);
  return true;
}

/** Normalizes a hostname for case-insensitive, bracket/trailing-dot-safe comparisons. */
export function normalizeHostname(hostname: string): string {
  return hostname
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();
}

/**
 * Returns true when `hostnameOrUrl` matches any explicitly blocked host
 * (exact match or subdomain, case-insensitive).
 */
export function isHostBlocked(
  hostnameOrUrl: string,
  blockedHosts?: readonly string[],
): boolean {
  if (!blockedHosts || blockedHosts.length === 0) return false;
  let hostname = hostnameOrUrl.trim();
  if (/^https?:\/\//i.test(hostname)) {
    try {
      hostname = new URL(hostname).hostname;
    } catch {
      return false;
    }
  }
  const normalized = normalizeHostname(hostname);
  if (!normalized) return false;
  return blockedHosts.some((entry) => {
    const blocked = normalizeHostname(entry);
    if (!blocked) return false;
    return normalized === blocked || normalized.endsWith(`.${blocked}`);
  });
}

function isBlockedHostname(hostname: string): boolean {
  const lower = normalizeHostname(hostname);
  if (!lower) return true;
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata" ||
    lower === "metadata.google.internal"
  ) {
    return true;
  }
  const version = isIP(lower);
  if (version !== 0) {
    return isPrivateOrReservedIp(lower);
  }
  return false;
}

/**
 * Validates that `rawUrl` is a well-formed `http:` or `https:` URL without
 * embedded credentials and (unless `allowPrivateAddresses` is explicitly set)
 * does not target localhost, private, link-local or metadata addresses.
 */
export function assertHttpUrl(
  rawUrl: string,
  options: UrlSafetyOptions = {},
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new InvalidSourceUrlError();
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new InvalidSourceUrlError();
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new InvalidSourceUrlError("source url must not contain credentials");
  }
  if (!options.allowPrivateAddresses && isBlockedHostname(parsed.hostname)) {
    throw new InvalidSourceUrlError(
      "source url must not target private, loopback or metadata hosts",
    );
  }
  return parsed;
}

/**
 * Verifies both literal hostname rules and resolved DNS addresses before
 * issuing an outbound HTTP request, blocking SSRF to private networks.
 */
export async function assertSafeFetchTarget(
  url: URL,
  options: UrlSafetyOptions & { lookupAddresses?: DnsLookupFn } = {},
): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeFetchTargetError("non-http fetch target");
  }
  if (url.username !== "" || url.password !== "") {
    throw new UnsafeFetchTargetError(
      "fetch target must not contain credentials",
    );
  }
  if (isHostBlocked(url.hostname, options.blockedHosts)) {
    throw new BlockedFetchHostError(normalizeHostname(url.hostname));
  }
  if (options.allowPrivateAddresses) return;

  const bareHost = url.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedHostname(bareHost)) {
    throw new UnsafeFetchTargetError();
  }

  // Literal public IPs need no DNS lookup; hostnames must resolve only to public IPs.
  if (isIP(bareHost) !== 0) return;

  const lookupFn = options.lookupAddresses ?? defaultDnsLookup;
  let addresses: string[];
  try {
    addresses = await lookupFn(bareHost);
  } catch {
    throw new UnsafeFetchTargetError("could not resolve fetch target host");
  }
  if (
    addresses.length === 0 ||
    addresses.some((address) => isPrivateOrReservedIp(address))
  ) {
    throw new UnsafeFetchTargetError();
  }
}
