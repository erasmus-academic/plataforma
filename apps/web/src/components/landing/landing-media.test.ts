import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CAPABILITY_ITEMS,
  DRAWER_LINKS,
  GUIDE_FEATURED_MEDIA,
  GUIDE_ROWS,
  HERO_SLIDES,
  type LandingMediaSlot,
  MANIFESTO_MEDIA,
  SHOWCASE_INTRO_MEDIA,
  SHOWCASE_SCENES,
} from "./landing-media";

const WEB_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const PUBLIC_DIR = path.join(WEB_ROOT, "public");
const ATTRIBUTION_PATH = path.join(
  PUBLIC_DIR,
  "images",
  "landing",
  "ATTRIBUTION.md",
);
const DOCKERFILE_PATH = path.join(WEB_ROOT, "Dockerfile");

function hasWebpExifChunk(bytes: Buffer): boolean {
  // RIFF....WEBP followed by 4-byte chunk FourCCs + 4-byte little-endian sizes.
  if (bytes.length < 12) return false;
  if (
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.toString("ascii", 8, 12) !== "WEBP"
  ) {
    return false;
  }
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const fourcc = bytes.toString("ascii", offset, offset + 4);
    if (fourcc === "EXIF") return true;
    const chunkSize = bytes.readUInt32LE(offset + 4);
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  return false;
}

function collectAllLandingMediaSlots(): readonly LandingMediaSlot[] {
  return [
    ...HERO_SLIDES,
    MANIFESTO_MEDIA,
    SHOWCASE_INTRO_MEDIA,
    ...SHOWCASE_SCENES,
    ...CAPABILITY_ITEMS,
    GUIDE_FEATURED_MEDIA,
    ...GUIDE_ROWS,
    ...DRAWER_LINKS.map((link) => link.media),
  ];
}

describe("Landing public media assets and standalone Dockerfile (M6-06)", () => {
  it("points every landing media slot to an existing file under apps/web/public/images/landing/", () => {
    const slots = collectAllLandingMediaSlots();
    expect(slots.length).toBeGreaterThan(0);

    for (const slot of slots) {
      expect(
        slot.src,
        `slot ${slot.id} must define a public image path`,
      ).toEqual(expect.stringMatching(/^\/images\/landing\/.+\.webp$/));

      const relativePath = (slot.src as string).slice(1);
      const absolutePath = path.resolve(PUBLIC_DIR, relativePath);
      expect(
        absolutePath.startsWith(PUBLIC_DIR + path.sep),
        `slot ${slot.id} must resolve inside apps/web/public`,
      ).toBe(true);
      expect(
        existsSync(absolutePath),
        `missing public asset for slot ${slot.id}: ${slot.src}`,
      ).toBe(true);
      expect(
        statSync(absolutePath).size,
        `empty public asset for slot ${slot.id}: ${slot.src}`,
      ).toBeGreaterThan(0);
    }
  });

  it("uses three distinct, EXIF-free campus hero WebPs with verified open licenses in ATTRIBUTION.md (#180)", () => {
    expect(HERO_SLIDES).toHaveLength(3);
    const sources = HERO_SLIDES.map((slide) => slide.src);
    expect(new Set(sources).size).toBe(3);

    const attribution = readFileSync(ATTRIBUTION_PATH, "utf8");
    for (const slide of HERO_SLIDES) {
      const filename = path.basename(slide.src as string);
      const bytes = readFileSync(
        path.resolve(PUBLIC_DIR, (slide.src as string).slice(1)),
      );
      expect(
        hasWebpExifChunk(bytes),
        `${filename} must not embed EXIF metadata`,
      ).toBe(false);

      const row = attribution
        .split(/\r?\n/)
        .find((line) => line.startsWith(`| \`${filename}\` |`));
      expect(
        row,
        `${filename} must be attributed in ATTRIBUTION.md`,
      ).toBeTruthy();
      expect(row).toMatch(
        /\[(CC0 1\.0|CC BY [234]\.0|Public domain[^\]]*)\]\(https:\/\//i,
      );
      expect(row).not.toMatch(/\b(SA|NC|ND)\b/);
      expect(row).toContain("https://commons.wikimedia.org/wiki/File:");
    }
  });

  it("copies apps/web/public into the runner stage of apps/web/Dockerfile for standalone output", () => {
    const dockerfile = readFileSync(DOCKERFILE_PATH, "utf8");
    const runnerStageMatch = dockerfile.match(
      /^FROM\s+\S+\s+AS\s+runner\b[\s\S]*$/m,
    );
    expect(runnerStageMatch, "Dockerfile must define a runner stage").not.toBe(
      null,
    );

    const runnerStage = runnerStageMatch?.[0] ?? "";
    expect(runnerStage).toMatch(
      /^COPY\s+--from=build\s+--chown=node:node\s+\/repo\/apps\/web\/public\s+apps\/web\/public\s*$/m,
    );
  });
});
