"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import {
  FormErrorSummary,
  type FormErrors,
} from "../../../components/form-error";
import { Button } from "../../../components/ui/button";
import { Label } from "../../../components/ui/label";

export type DestinationOption = {
  id: string;
  name: string;
};

export function AnalysisRequestForm({
  destinations,
}: {
  destinations: readonly DestinationOption[];
}) {
  const router = useRouter();
  const t = useTranslations("StudentAnalysis");
  const [destinationId, setDestinationId] = useState(destinations[0]?.id ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<FormErrors | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!destinationId || submitting) return;
    setSubmitting(true);
    setErrors(null);

    try {
      const response = await fetch("/api/estudiante/analisis", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ destinationInstitutionId: destinationId }),
      });
      const payload = (await response.json().catch(() => null)) as {
        analysis?: { id?: string };
        error?: string;
      } | null;

      if (!response.ok || !payload?.analysis?.id) {
        switch (payload?.error) {
          case "context_required":
            setErrors({ summary: t("errorContextRequired") });
            break;
          case "same_institution":
            setErrors({ summary: t("errorSameInstitution") });
            break;
          case "reference":
            setErrors({ summary: t("errorReference") });
            break;
          default:
            setErrors({ summary: t("errorGeneric") });
            break;
        }
        setSubmitting(false);
        return;
      }

      router.push(`/estudiante/analisis/${payload.analysis.id}`);
      router.refresh();
    } catch {
      setErrors({ summary: t("errorGeneric") });
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormErrorSummary id="analysis-request-errors" errors={errors} />
      <div className="space-y-2">
        <Label htmlFor="destination-institution">{t("destinationLabel")}</Label>
        <select
          id="destination-institution"
          name="destinationInstitutionId"
          value={destinationId}
          onChange={(event) => setDestinationId(event.target.value)}
          disabled={submitting}
          required
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <option value="" disabled>
            {t("destinationPlaceholder")}
          </option>
          {destinations.map((destination) => (
            <option key={destination.id} value={destination.id}>
              {destination.name}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" disabled={submitting || !destinationId}>
        {submitting ? t("requestSubmitting") : t("requestSubmit")}
      </Button>
    </form>
  );
}
