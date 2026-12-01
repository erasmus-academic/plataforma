const HTML_META_SCAN_BYTES = 32 * 1024;
const META_TAG_RE = /<meta\b[^>]*>/gi;
const ATTR_RE =
  /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

/** Checks the W3C TDMRep HTTP response header (`tdm-reservation: 1`). */
export function hasTdmReservationHeader(headers: Headers): boolean {
  const value = headers.get("tdm-reservation")?.trim();
  return value === "1";
}

/** Checks for `<meta name="tdm-reservation" content="1">` in HTML. */
export function hasTdmReservationMeta(html: string): boolean {
  for (const match of html.matchAll(META_TAG_RE)) {
    const tag = match[0];
    let name: string | undefined;
    let content: string | undefined;
    for (const attr of tag.matchAll(ATTR_RE)) {
      const key = attr[1]?.toLowerCase();
      const val = (attr[2] ?? attr[3] ?? attr[4] ?? "").trim();
      if (key === "name") name = val.toLowerCase();
      if (key === "content") content = val;
    }
    if (name === "tdm-reservation" && content === "1") {
      return true;
    }
  }
  return false;
}

/**
 * Detects a machine-readable TDM reservation in an HTTP response (headers or
 * HTML `<meta>` tag). Reserved content must never be stored.
 */
export function detectTdmReservationFromResponse(
  headers: Headers,
  contentType: string | null,
  bytes: Uint8Array,
): boolean {
  if (hasTdmReservationHeader(headers)) return true;
  const ct = contentType?.toLowerCase() ?? "";
  if (ct.includes("html") || ct.includes("xhtml")) {
    const head = new TextDecoder("utf-8", { fatal: false }).decode(
      bytes.subarray(0, HTML_META_SCAN_BYTES),
    );
    if (hasTdmReservationMeta(head)) return true;
  }
  return false;
}
