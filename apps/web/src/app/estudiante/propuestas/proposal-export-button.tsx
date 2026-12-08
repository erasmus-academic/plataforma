"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "../../../components/ui/button";

/**
 * Creates (idempotently) and downloads the «NO OFICIAL» PDF of an immutable
 * proposal version. The outcome is announced in a polite live region.
 */
export function ProposalExportButton({
  versionId,
  versionNumber,
  appearance = "table",
}: {
  versionId: string;
  versionNumber: number;
  /** "home": the canvas card button, «PDF NO OFICIAL», with the message below. */
  appearance?: "table" | "home";
}) {
  const t = useTranslations("StudentProposals");
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{
    kind: "done" | "error";
    text: string;
  } | null>(null);

  async function handleExport() {
    if (working) return;
    setWorking(true);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/estudiante/propuestas/versiones/${versionId}/exportar`,
        { method: "POST" },
      );
      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok || !contentType.startsWith("application/pdf")) {
        setMessage({ kind: "error", text: t("exportPdfError") });
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `propuesta-no-oficial-v${versionNumber}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage({
        kind: "done",
        text: t("exportPdfDone", { number: versionNumber }),
      });
    } catch {
      setMessage({ kind: "error", text: t("exportPdfError") });
    } finally {
      setWorking(false);
    }
  }

  return (
    <div
      className={`flex flex-col gap-1 ${appearance === "home" ? "items-start" : "items-end"}`}
    >
      {appearance === "home" ? (
        <Button
          type="button"
          variant="outline"
          onClick={handleExport}
          disabled={working}
          aria-label={t("exportPdfHomeNamed", { number: versionNumber })}
          className="min-h-10 gap-2 rounded-[9px] px-3.5"
        >
          {working ? (
            t("exportPdfWorking")
          ) : (
            <>
              {t("exportPdfShort")}{" "}
              <span className="font-mono text-xs tracking-[0.06em] text-accent-text">
                {t("exportPdfUnofficial")}
              </span>
            </>
          )}
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleExport}
          disabled={working}
          aria-label={t("exportPdfNamed", { number: versionNumber })}
        >
          {working ? t("exportPdfWorking") : t("exportPdf")}
        </Button>
      )}
      <p
        aria-live="polite"
        className={
          message?.kind === "error"
            ? "text-xs text-destructive"
            : "text-xs text-muted-foreground"
        }
      >
        {message?.text}
      </p>
    </div>
  );
}
