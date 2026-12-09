"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "../../../../components/ui/button";

/**
 * «Volver a analizar» (M6-09): asks for a new analysis of the same
 * destination through the existing request (I2-09). The engine reuses the
 * current one when nothing it depends on has changed, and says so. Without
 * a current analysis it is «Analizar {destino}» (list of analyses).
 */
export function ReanalyzeButton({
  destinationId,
  currentId,
  destination,
}: {
  destinationId: string;
  currentId: string | null;
  /** Name of the destination, for «Analizar {destino}». */
  destination?: string;
}) {
  const t = useTranslations("StudentMotor");
  const router = useRouter();
  const [state, setState] = useState<"idle" | "pending" | "same" | "error">(
    "idle",
  );

  async function request() {
    setState("pending");
    try {
      const response = await fetch("/api/estudiante/analisis", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ destinationInstitutionId: destinationId }),
      });
      const payload = (await response.json().catch(() => null)) as {
        analysis?: { id?: string };
      } | null;
      const id = payload?.analysis?.id;
      if (!response.ok || !id) {
        setState("error");
        return;
      }
      if (id === currentId) {
        setState("same");
        router.refresh();
        return;
      }
      router.push(`/estudiante/analisis/${id}`);
    } catch {
      setState("error");
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={request}
        disabled={state === "pending"}
        aria-busy={state === "pending"}
        className="min-h-10 rounded-[9px] bg-surface px-3.5"
      >
        {state === "pending"
          ? t("reanalyzing")
          : currentId === null
            ? t("analyze", { destination: destination ?? "" })
            : t("reanalyze")}
      </Button>
      <p
        role="status"
        className="basis-full text-[13px] text-ink-2 empty:hidden"
      >
        {state === "same"
          ? t("reanalyzeSame")
          : state === "error"
            ? t("reanalyzeError")
            : null}
      </p>
    </>
  );
}
