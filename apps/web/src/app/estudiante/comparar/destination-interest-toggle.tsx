"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "../../../components/ui/button";

export function DestinationInterestToggle({
  destinationInstitutionId,
  offerId,
  interestId,
}: {
  destinationInstitutionId: string;
  offerId: string | null;
  interestId: string | null;
}) {
  const router = useRouter();
  const t = useTranslations("StudentComparison");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = interestId
        ? await fetch(`/api/estudiante/destinos/${interestId}`, {
            method: "DELETE",
          })
        : await fetch("/api/estudiante/destinos", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              destinationInstitutionId,
              ...(offerId ? { offerId } : {}),
            }),
          });
      if (!response.ok) {
        setError(t("toggleError"));
        return;
      }
      router.refresh();
    } catch {
      setError(t("toggleError"));
    } finally {
      setBusy(false);
    }
  }

  const label = interestId
    ? busy
      ? t("removingInterest")
      : t("removeInterest")
    : busy
      ? t("addingInterest")
      : t("addInterest");

  return (
    <div className="space-y-1">
      <Button
        type="button"
        size="sm"
        variant={interestId ? "outline" : "default"}
        onClick={handleClick}
        disabled={busy}
      >
        {label}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
