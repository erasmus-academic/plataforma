"use client";

import type { EntryKind, EntryRecord } from "@ea/institutions";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { FormErrorSummary } from "../../../components/form-error";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { saveInstitutionEntry } from "./actions";
import { type EntryOptions, formFields, sectionPath } from "./sections";

const controlClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";

export function EntryForm({
  kind,
  record,
  options,
}: {
  kind: EntryKind;
  record?: EntryRecord;
  options: EntryOptions;
}) {
  const t = useTranslations("Institutions");
  const fieldLabel = useTranslations("InstitutionFields");
  const errorMessage = useTranslations("InstitutionErrors");
  const [values, setValues] = useState<Record<string, string | null>>(
    record ?? {},
  );
  const [result, action, pending] = useActionState(
    saveInstitutionEntry.bind(null, kind, record?.id ?? null),
    null,
  );

  function setValue(name: string, value: string) {
    setValues((current) => ({
      ...current,
      [name]: value,
      ...(name === "institutionId" ? { centreId: "" } : {}),
    }));
  }

  return (
    <form action={action} aria-labelledby="entry-heading" className="space-y-5">
      <h2 id="entry-heading" className="text-xl font-semibold">
        {record ? t("edit") : t("create")}
      </h2>
      {kind === "studyPlan" && record && (
        <p className="text-sm text-muted-foreground">{t("planEditHelp")}</p>
      )}
      <FormErrorSummary
        id="institution-form-error"
        errors={
          result && !result.ok ? { summary: errorMessage(result.error) } : null
        }
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {formFields(kind).map(({ name, type, optional, relation, fixed }) => {
          const value = values[name] ?? "";
          const id = `entry-${name}`;
          const choices = relation
            ? (options[relation] ?? []).filter((option) => {
                if (relation === "centre")
                  return option.institutionId === values.institutionId;
                if (relation === "studyPlan" && record)
                  return option.degreeId === record.degreeId;
                return true;
              })
            : [];
          const disabled = fixed && Boolean(record);
          return (
            <div
              key={name}
              className={
                type === "quote" ? "space-y-2 sm:col-span-2" : "space-y-2"
              }
            >
              <Label htmlFor={id}>{fieldLabel(name)}</Label>
              {relation ? (
                <>
                  {disabled && (
                    <input type="hidden" name={name} value={value} />
                  )}
                  <select
                    id={id}
                    name={disabled ? undefined : name}
                    value={value}
                    disabled={disabled}
                    required={!optional}
                    onChange={(event) => setValue(name, event.target.value)}
                    className={controlClass}
                  >
                    <option value="">
                      {t(optional ? "noSelection" : "choose")}
                    </option>
                    {choices.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </>
              ) : type === "quote" ? (
                <textarea
                  id={id}
                  name={name}
                  value={value}
                  required
                  rows={3}
                  maxLength={4000}
                  aria-describedby="quote-help"
                  onChange={(event) => setValue(name, event.target.value)}
                  className={controlClass}
                />
              ) : (
                <Input
                  id={id}
                  name={name}
                  type={type ?? "text"}
                  value={value}
                  required={!optional}
                  onChange={(event) => setValue(name, event.target.value)}
                />
              )}
              {type === "quote" && (
                <p id="quote-help" className="text-sm text-muted-foreground">
                  {t("quoteHelp")}
                </p>
              )}
              {name === "academicYear" && (
                <p className="text-sm text-muted-foreground">{t("yearHelp")}</p>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {t(pending ? "saving" : "save")}
        </Button>
        <Button variant="outline" asChild>
          <Link href={sectionPath(kind)}>{t("cancel")}</Link>
        </Button>
      </div>
    </form>
  );
}
