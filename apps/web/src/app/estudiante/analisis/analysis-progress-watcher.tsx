"use client";

import type { AnalysisStatus } from "@ea/engine";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../../components/ui/alert";
import { Button } from "../../../components/ui/button";

const POLL_INTERVAL_MS = 4_000;

export function AnalysisProgressWatcher({
  analysisId,
  initialStatus,
}: {
  analysisId: string;
  initialStatus: AnalysisStatus;
}) {
  const router = useRouter();
  const t = useTranslations("StudentAnalysis");
  const [checking, setChecking] = useState(false);

  const inProgress = initialStatus === "queued" || initialStatus === "running";

  useEffect(() => {
    if (!inProgress) return;
    let active = true;

    async function poll() {
      try {
        const response = await fetch(`/api/estudiante/analisis/${analysisId}`, {
          cache: "no-store",
        });
        if (!response.ok || !active) return;
        const payload = (await response.json().catch(() => null)) as {
          analysis?: { status?: AnalysisStatus };
        } | null;
        const nextStatus = payload?.analysis?.status;
        if (nextStatus && nextStatus !== "queued" && nextStatus !== "running") {
          router.refresh();
        }
      } catch {
        // Transient polling failures are ignored; user can also refresh manually.
      }
    }

    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [analysisId, inProgress, router]);

  if (!inProgress) return null;

  function handleManualRefresh() {
    setChecking(true);
    router.refresh();
    window.setTimeout(() => setChecking(false), 600);
  }

  return (
    <Alert role="status" aria-live="polite">
      <AlertTitle>{t("progressTitle")}</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>{t("progressBody")}</p>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            disabled={checking}
          >
            {checking ? t("progressRefreshing") : t("progressRefresh")}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
