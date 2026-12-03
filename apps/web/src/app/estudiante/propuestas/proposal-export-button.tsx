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
}: {
  versionId: string;
  versionNumber: number;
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
    <div className="flex flex-col items-end gap-1">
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
