import { ANALYSIS_DISCLAIMER, containsForbiddenAcademicTerm } from "@ea/engine";
import {
  containsForbiddenAcademicStatusTerm,
  PROPOSAL_UNOFFICIAL_MARK,
} from "@ea/mobility";
import { describe, expect, it } from "vitest";
import messages from "../../messages/es.json";

const GUARANTEED_TERM_RE = /\bgarantizad[oa]s?\b/iu;
const HARDCODED_INSTITUTION_RE = /\b(UAM|URJC|Brno|IZU|IPK|Complutense)\b/i;

describe("Home public landing copy guard (M6-06, D05, D19)", () => {
  it("keeps the exact mandatory non-approval disclaimer in Home", () => {
    expect(messages.Home.disclaimer).toBe(ANALYSIS_DISCLAIMER);
  });

  it("keeps the exact «NO OFICIAL» mark for illustrative PDF previews", () => {
    expect(messages.Home.unofficialMark).toBe(PROPOSAL_UNOFFICIAL_MARK);
    expect(messages.Home.previewPdfBadge).toContain(PROPOSAL_UNOFFICIAL_MARK);
  });

  it("never uses forbidden academic endorsement or guarantee wording in Home", () => {
    const offenders: string[] = [];
    for (const [key, value] of Object.entries(messages.Home)) {
      if (
        containsForbiddenAcademicTerm(value) ||
        containsForbiddenAcademicStatusTerm(value) ||
        GUARANTEED_TERM_RE.test(value)
      ) {
        offenders.push(`Home.${key}: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the exact two-sentence hero heading, CTAs and removes hero micro-labels (#180)", () => {
    expect(messages.Home.heroHeadingLead).toBe("Prepara tu Erasmus.");
    expect(messages.Home.heroHeadingAccent).toBe("Todo en un mismo sitio.");
    expect(messages.Home.heroPrimaryCta).toBe("Empezar gratis");
    expect(messages.Home.heroSecondaryCta).toBe("Explorar la plataforma");

    const homeKeys = Object.keys(messages.Home);
    expect(homeKeys).not.toContain("heroEyebrow1");
    expect(homeKeys).not.toContain("heroEyebrow2");
    expect(homeKeys).not.toContain("heroEyebrow3");
  });

  it("identifies each hero campus photo with an editorial caption (campus · locality)", () => {
    const captions = [
      messages.Home.heroSlide1Caption,
      messages.Home.heroSlide2Caption,
      messages.Home.heroSlide3Caption,
    ];
    expect(new Set(captions).size).toBe(3);
    for (const caption of captions) {
      expect(caption).toContain("·");
      expect(caption.length).toBeGreaterThan(15);
    }
  });

  it("never hardcodes pilot institution names or codes in Home copy", () => {
    const offenders: string[] = [];
    for (const [key, value] of Object.entries(messages.Home)) {
      if (HARDCODED_INSTITUTION_RE.test(value)) {
        offenders.push(`Home.${key}: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
