import { closeDb } from "@ea/db";
import { getDestinationAnalysis } from "@ea/engine";
import { getAuth, loadUserActorByEmail } from "@ea/identity";
import { closeJobs } from "@ea/jobs";
import { afterAll, describe, expect, it } from "vitest";
import { alertsView } from "../../apps/web/src/app/estudiante/_home/alerts.ts";
import {
  balanceFor,
  destinationTabs,
} from "../../apps/web/src/app/estudiante/_home/destinations.ts";
import { getStudentHome } from "../../apps/web/src/app/estudiante/_home/get-student-home.ts";
import {
  headlineFor,
  nextStepView,
} from "../../apps/web/src/app/estudiante/_home/hero.ts";
import { seedDemo } from "../../apps/worker/src/commands/seed-demo-scenario.ts";
import {
  closeSql,
  newEmail,
  PASSWORD,
  verificationTokenFor,
} from "./helpers.ts";

// The local demo seed (M6-03b) builds the prototype scenario of the student
// home for a fictitious account; nothing here is real.

async function verifiedAccount(): Promise<string> {
  const email = newEmail();
  await getAuth().api.signUpEmail({
    body: { email, password: PASSWORD, name: "" },
  });
  await getAuth().api.verifyEmail({
    query: { token: verificationTokenFor(email) },
  });
  return email;
}

afterAll(async () => {
  await closeJobs();
  await closeDb();
  await closeSql();
});

describe("seed:demo (M6-03b)", () => {
  it("builds the prototype scenario of the student home", async () => {
    const email = await verifiedAccount();
    const seeded = await seedDemo(email, new Date());
    const [bo, br, lo, dr] = seeded.destinations;

    const home = await getStudentHome(await loadUserActorByEmail(email));
    expect(home.state).toBe("en_marcha");
    expect(home.origin?.courses).toHaveLength(5);
    expect(home.origin?.creditsTotal).toBe("30");
    expect(home.destinations.map((d) => d.institutionId)).toEqual([
      bo,
      br,
      lo,
      dr,
    ]);
    expect(home.destinations.map((d) => d.analysis?.status ?? null)).toEqual([
      "completed",
      "needs_review",
      "queued",
      null,
    ]);

    // Bologna: N:M block, a conditional block and a course without a block.
    const bologna = home.destinations[0]?.totals;
    expect(bologna).toMatchObject({
      recomendada: "18",
      condicional: "6",
      sinBloque: "6",
      // Same selection and recorded editions: the home may compare it with
      // today's 30 ECTS, with the same rule as the Motor headline.
      comparable: true,
    });
    const nm = home.matrix
      .flatMap((row) => row.cells)
      .find((cell) => cell.kind === "bloque" && cell.siblingCourseIds.length);
    expect(nm).toBeDefined();
    // Brno: 5 ECTS against 6 is conditional under the credits rule.
    expect(home.destinations[1]?.totals?.condicional).toBe("6");

    // Deadline nine days ahead with its source, and the guide change.
    expect(home.deadlines[0]).toMatchObject({
      label: "Learning Agreement",
      daysLeft: 9,
    });
    expect(home.alerts.map((a) => a.kind)).toEqual(
      expect.arrayContaining(["plazo", "guia_cambiada"]),
    );
    expect(home.nextStep.rule).toBe("plazo_cercano");

    // The Motor reads what changed (M6-09): Brno's guide superseded an
    // edition the analysis used; Bologna has no change.
    const actor = await loadUserActorByEmail(email);
    const brnoId = home.destinations[1]?.analysis?.id ?? "";
    const brno = await getDestinationAnalysis(actor, brnoId);
    if (!brno.ok) throw new Error(brno.error);
    expect(brno.analysis.changes).toEqual([
      expect.objectContaining({ kind: "course_edition_superseded" }),
    ]);
    // Written in the same marking, a few milliseconds apart.
    expect(
      Math.abs(
        (brno.analysis.changes?.[0]?.at.getTime() ?? 0) -
          (brno.analysis.reviewMarkedAt?.getTime() ?? 0),
      ),
    ).toBeLessThan(1_000);
    const boId = home.destinations[0]?.analysis?.id ?? "";
    const bologna2 = await getDestinationAnalysis(actor, boId);
    if (!bologna2.ok) throw new Error(bologna2.error);
    expect(bologna2.analysis.changes).toEqual([]);
    // The analysis recorded the origin edition of every chosen course, also
    // of the one without a block, so the Motor can prove the 30 ECTS.
    const originEditions = (home.origin?.courses ?? []).map((c) => c.editionId);
    expect(originEditions).toHaveLength(5);
    expect(bologna2.analysis.inputEditionIds).toEqual(
      expect.arrayContaining(originEditions),
    );

    // Focus on the last completed analysis: Bologna, with its proposal.
    expect(home.focus.destinationId).toBe(bo);
    expect(home.proposal).toMatchObject({
      blockCount: 2,
      hasUnversionedChanges: true,
    });
    expect(home.proposal?.versions).toHaveLength(1);
    expect(home.evidence?.status).toBe("condicional");
    expect(home.evidence?.doubts.map((d) => d.message)).toEqual([
      expect.stringContaining("prácticas de laboratorio"),
    ]);

    // Block 1 of the home: conditional credits never count as recommended.
    expect(headlineFor(home)).toMatchObject({
      kind: "resultado",
      recommended: "18",
      conditional: "6",
      uncovered: "6",
      uncoveredTitles: ["Ingeniería del Software"],
      total: "30",
    });
    expect(nextStepView(home)).toMatchObject({
      rule: "plazo_cercano",
      values: { label: "Learning Agreement", days: 9 },
      primary: { kind: "external" },
    });

    // Block 2: the deadline is already the next step, so only Brno's
    // changed guide is listed.
    expect(alertsView(home)).toEqual([
      expect.objectContaining({
        kind: "guia_cambiada",
        destination: "Brno (demostración)",
      }),
    ]);
    expect(
      destinationTabs(home).map((t) => [t.name, t.current, t.metric.kind]),
    ).toEqual([
      ["Bolonia (demostración)", true, "resultado"],
      ["Brno (demostración)", false, "resultado"],
      ["Łódź (demostración)", false, "analizando"],
      ["Dresde (demostración)", false, "sin_analisis"],
    ]);
    const balance = balanceFor(home);
    if (balance?.kind !== "resultado") throw new Error("unexpected balance");
    expect(balance.segments.map((s) => [s.kind, s.credits])).toEqual([
      ["recomendada", "18"],
      ["condicional", "6"],
      ["sin_cubrir", "6"],
    ]);
    expect(balance).toMatchObject({
      origin: "30",
      destinationCredits: "24",
      difference: { sign: "negative", value: "6" },
    });
  });

  it("refuses an account that already has a context, and remote databases", async () => {
    const email = await verifiedAccount();
    await seedDemo(email, new Date());
    await expect(seedDemo(email, new Date())).rejects.toThrow(
      /already has an academic context/,
    );
    await expect(
      seedDemo(email, new Date(), {
        DATABASE_URL: "postgres://u:p@ea.postgres.database.azure.com/ea",
      }),
    ).rejects.toThrow(/remote_database/);
  });
});
