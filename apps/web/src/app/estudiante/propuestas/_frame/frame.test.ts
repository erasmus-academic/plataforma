import { describe, expect, it } from "vitest";
import { latestDraftId, type ProposalFrameInput, proposalFrame } from "./frame";

const item = (credits: string, system = "ECTS") => ({
  editionId: null,
  courseId: null,
  code: "X",
  title: "X",
  creditsValue: credits,
  creditsSystem: system,
  period: "S1" as const,
  academicYear: null,
  sourceUrl: null,
  sourceDate: null,
  extractionId: null,
});

const block = (origin: string[], destination: string[], system = "ECTS") => ({
  originItems: origin.map((c) => item(c, system)),
  destinationItems: destination.map((c) => item(c, system)),
});

const draft = (
  id: string,
  destination: string,
  over: Partial<ProposalFrameInput["draft"]> = {},
): ProposalFrameInput["draft"] => ({
  id,
  title: `Propuesta para ${destination}`,
  academicYear: "2026-27",
  destinationInstitutionId: destination,
  updatedAt: new Date("2026-12-09T10:00:00Z"),
  blocks: [block(["6"], ["6"]), block(["6"], ["4", "2.5"])],
  ...over,
});

const version = (n: number, destination: string, at: string) => ({
  id: `v${n}-${destination}`,
  destinationInstitutionId: destination,
  versionNumber: n,
  createdAt: new Date(at),
});

function input(over: Partial<ProposalFrameInput> = {}): ProposalFrameInput {
  const bo = draft("d-bo", "bo");
  return {
    draft: bo,
    drafts: [bo, draft("d-br", "br")],
    versions: [
      version(2, "bo", "2026-12-08T10:00:00Z"),
      version(1, "bo", "2026-12-01T10:00:00Z"),
      version(1, "br", "2026-12-02T10:00:00Z"),
    ],
    institutions: [
      { id: "bo", name: "Bolonia" },
      { id: "br", name: "Brno" },
    ],
    ...over,
  };
}

describe("proposalFrame (M6-11, block 1)", () => {
  it("shows the route, one tab per destination and the exact balance", () => {
    const f = proposalFrame(input());
    expect(f.academicYear).toBe("2026/27");
    expect(f.title).toBe("Propuesta para bo");
    expect(f.destination).toBe("Bolonia");
    expect(f.tabs).toEqual([
      {
        draftId: "d-bo",
        destination: "Bolonia",
        href: "/estudiante/propuestas/d-bo",
        current: true,
        versions: 2,
      },
      {
        draftId: "d-br",
        destination: "Brno",
        href: "/estudiante/propuestas/d-br",
        current: false,
        versions: 1,
      },
    ]);
    // 12 origin and 12.5 destination: +0.5, exact.
    expect(f.balance).toEqual({
      kind: "exacto",
      origin: "12",
      destination: "12.5",
      difference: { sign: "positive", value: "0.5" },
      system: "ECTS",
    });
  });

  it("says whether the draft changed since its last version", () => {
    expect(proposalFrame(input()).state).toEqual({
      kind: "sin_guardar",
      base: 2,
    });
    expect(proposalFrame(input()).lastVersion).toEqual({
      id: "v2-bo",
      number: 2,
    });
    const saved = draft("d-bo", "bo", {
      updatedAt: new Date("2026-12-07T10:00:00Z"),
    });
    expect(proposalFrame(input({ draft: saved })).state).toEqual({
      kind: "guardado",
      version: 2,
    });
    expect(proposalFrame(input({ versions: [] }))).toMatchObject({
      state: { kind: "sin_versiones" },
      lastVersion: null,
    });
  });

  it("never adds credits of different systems", () => {
    const mixed = draft("d-bo", "bo", {
      blocks: [block(["6"], ["6"]), block(["6"], ["5"], "CFU")],
    });
    expect(proposalFrame(input({ draft: mixed })).balance).toEqual({
      kind: "sistemas_mezclados",
    });
    const empty = draft("d-bo", "bo", { blocks: [] });
    expect(proposalFrame(input({ draft: empty })).balance).toEqual({
      kind: "vacio",
    });
  });

  it("keeps one tab per destination, the draft edited last", () => {
    const older = draft("d-bo-old", "bo", {
      updatedAt: new Date("2026-11-01T10:00:00Z"),
    });
    const f = proposalFrame(
      input({ drafts: [older, draft("d-bo", "bo"), draft("d-br", "br")] }),
    );
    expect(f.tabs.map((t) => t.draftId)).toEqual(["d-bo", "d-br"]);
    // The draft in view always has its tab, even if it is not the latest.
    expect(
      proposalFrame(
        input({ draft: older, drafts: [older, draft("d-bo", "bo")] }),
      ).tabs.map((t) => [t.draftId, t.current]),
    ).toEqual([["d-bo-old", true]]);
  });

  it("counts the versions of the drafts the student deleted", () => {
    expect(proposalFrame(input()).deletedVersions).toBe(0);
    const f = proposalFrame(
      input({
        drafts: [draft("d-bo", "bo")],
        versions: [
          version(1, "bo", "2026-12-01T10:00:00Z"),
          version(1, "pz", "2026-11-01T10:00:00Z"),
          version(2, "pz", "2026-11-02T10:00:00Z"),
        ],
      }),
    );
    expect(f.deletedVersions).toBe(2);
  });

  it("opens the draft edited last", () => {
    expect(
      latestDraftId([
        { id: "a", updatedAt: new Date("2026-12-01") },
        { id: "b", updatedAt: new Date("2026-12-05") },
      ]),
    ).toBe("b");
    expect(latestDraftId([])).toBeNull();
  });
});
