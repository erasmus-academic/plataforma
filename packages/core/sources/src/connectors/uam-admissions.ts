import { extractTextItems, type StructuredTextItem } from "unpdf";
import { politeHttpRequest } from "../http-polite.ts";
import type { HostRateLimiter } from "../rate-limiter.ts";
import type { RobotsCache } from "../robots.ts";
import { UAM_MIN_INTERVAL_SECONDS } from "./uam.ts";

type Sector = "own" | "affiliated";
type Offering = {
  type: "degree" | "double" | "integrated";
  sector: Sector;
  offeredPlaces: number;
  evidence: { url: string; quote: string };
};
type Grid = {
  name: readonly [number, number];
  places: readonly [number, number];
};
const regular: readonly Grid[] = [
  { name: [185, 345], places: [347, 367] },
  { name: [499, 660], places: [660, 680] },
];
const double: Grid = { name: [213, 453], places: [460, 480] };

function inRange(
  value: number,
  [start, end]: readonly [number, number],
): boolean {
  return value >= start && value < end;
}

function readColumns(
  items: readonly StructuredTextItem[],
  columns: Grid,
  sector: Sector,
  type: "degree" | "double",
  pageUrl: string,
): Offering[] {
  const places = items.filter(
    (item) =>
      inRange(item.x, columns.places) && /^\d{1,3}$/.test(item.str.trim()),
  );
  const names = new Map(
    places.map((place) => [place, [] as StructuredTextItem[]]),
  );
  for (const item of items) {
    if (
      !inRange(item.x, columns.name) ||
      !/[a-záéíóúñ]/i.test(item.str) ||
      /^(?:GRADOS|DOBLES GRADOS|OFERTA|RAMA DE CONOCIMIENTO)$/i.test(
        item.str.trim(),
      )
    )
      continue;
    const nearest = places.reduce<StructuredTextItem | null>((best, place) => {
      const gap = Math.abs(place.y - item.y);
      return gap <= 8.6 && (!best || gap < Math.abs(best.y - item.y))
        ? place
        : best;
    }, null);
    if (nearest) names.get(nearest)?.push(item);
  }
  return places.flatMap((place) => {
    const quote = names
      .get(place)
      ?.sort((a, b) => b.y - a.y || a.x - b.x)
      .map((item) => item.str.trim())
      .join(" ")
      .replace(/\s+/gu, " ")
      .trim();
    if (!quote || /@|https?:|NIF|DNI|Firma|Validaci[oó]n/i.test(quote))
      return [];
    return [
      {
        type: /^PARS\b/i.test(quote) ? "integrated" : type,
        sector,
        offeredPlaces: Number(place.str.trim()),
        evidence: { url: pageUrl, quote },
      },
    ];
  });
}

/**
 * The UAM decree uses a two-column table and a separate doubles grid.
 * The admissions universe counts offered places, including zero-place rows
 * and affiliated campuses. None of these counts is a SIGMA guide denominator.
 */
export function parseUamAdmissionsTable(
  pages: readonly StructuredTextItem[][],
  url: string,
  academicYear: string,
) {
  const [start, end] = academicYear.split("-");
  const yearLabel = `${start}-${start?.slice(0, 2)}${end}`;
  const title = pages[0]?.map((item) => item.str).join(" ") ?? "";
  if (!title.includes(yearLabel))
    throw new Error("Admissions bulletin academic year differs from selection");
  if (pages.length !== 4)
    throw new Error("UAM admissions bulletin table layout is unrecognized");
  const page2 = regular.flatMap((grid) =>
    readColumns(pages[1] ?? [], grid, "own", "degree", `${url}#page=2`),
  );
  const page3 = pages[2] ?? [];
  const doublesHeading = page3.find(
    (item) => item.str.trim() === "DOBLES GRADOS",
  );
  if (!doublesHeading)
    throw new Error("UAM admissions double degree table was not found");
  const continued = regular.flatMap((grid) =>
    readColumns(
      page3.filter((item) => item.y > doublesHeading.y),
      grid,
      "own",
      "degree",
      `${url}#page=3`,
    ),
  );
  const doubleDegrees = readColumns(
    page3.filter((item) => item.y < doublesHeading.y),
    double,
    "own",
    "double",
    `${url}#page=3`,
  );
  const affiliated = regular.flatMap((grid) =>
    readColumns(pages[3] ?? [], grid, "affiliated", "degree", `${url}#page=4`),
  );
  return {
    evidence: { url, quote: `curso académico ${yearLabel}` },
    offerings: [...page2, ...continued, ...doubleDegrees, ...affiliated],
  };
}

export async function collectUamAdmissions(
  url: string,
  academicYear: string,
  network?: { rateLimiter: HostRateLimiter; robotsCache: RobotsCache },
) {
  const target = new URL(url);
  if (
    target.origin !== "https://www.uam.es" ||
    !target.pathname.startsWith("/BOUAM/documento/")
  ) {
    throw new Error(
      "UAM admissions bulletin must come from the BOUAM document site",
    );
  }
  if (target.username || target.password || target.hash) {
    throw new Error(
      "UAM admissions bulletin URL must identify the original PDF",
    );
  }
  const response = await politeHttpRequest({
    ...network,
    url,
    minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
    maxBytes: 15 * 1024 * 1024,
    fetchFn: (resource, options) => {
      const redirected = new URL(
        resource instanceof Request ? resource.url : resource,
      );
      if (redirected.origin !== target.origin) {
        return Promise.reject(
          new Error("UAM admissions redirected to another source"),
        );
      }
      return fetch(resource, options);
    },
  });
  if (response.outcome !== "ok")
    throw new Error(
      `UAM admissions bulletin unavailable: ${response.errorCode}`,
    );
  const { items } = await extractTextItems(response.bytes);
  return parseUamAdmissionsTable(items, url, academicYear);
}
