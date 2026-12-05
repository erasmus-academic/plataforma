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
const DOCKERFILE_PATH = path.join(WEB_ROOT, "Dockerfile");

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
