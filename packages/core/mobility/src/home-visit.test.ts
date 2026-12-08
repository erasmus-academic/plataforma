import { describe, expect, it } from "vitest";
import { HOME_VISIT_GAP_MS, nextHomeVisit } from "./home-visit.ts";

const at = (minutes: number) =>
  new Date(Date.UTC(2026, 11, 8, 12, 0) + minutes * 60_000);

describe("nextHomeVisit (M6-08)", () => {
  it("has nothing to compare on the first visit", () => {
    expect(nextHomeVisit(null, at(0))).toEqual({
      since: null,
      lastSeenAt: at(0),
      sinceAt: null,
    });
  });

  it("keeps the reference while the visit lasts", () => {
    const stored = { lastSeenAt: at(0), sinceAt: at(-3 * 24 * 60) };
    expect(nextHomeVisit(stored, at(10))).toEqual({
      since: at(-3 * 24 * 60),
      lastSeenAt: at(10),
      sinceAt: at(-3 * 24 * 60),
    });
    // Exactly at the gap it is still the same visit.
    expect(
      nextHomeVisit(stored, new Date(at(0).getTime() + HOME_VISIT_GAP_MS))
        .since,
    ).toEqual(at(-3 * 24 * 60));
  });

  it("starts a new visit after a longer pause", () => {
    const stored = { lastSeenAt: at(0), sinceAt: at(-60) };
    expect(nextHomeVisit(stored, at(31))).toEqual({
      since: at(0),
      lastSeenAt: at(31),
      sinceAt: at(0),
    });
  });

  it("never moves the last view back with a clock behind", () => {
    const stored = { lastSeenAt: at(10), sinceAt: null };
    expect(nextHomeVisit(stored, at(5))).toEqual({
      since: null,
      lastSeenAt: at(10),
      sinceAt: null,
    });
  });
});
