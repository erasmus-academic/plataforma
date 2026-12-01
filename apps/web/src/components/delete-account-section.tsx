"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { authClient } from "../lib/auth-client";
import { FieldError, FormErrorSummary, type FormErrors } from "./form-error";
import { Button } from "./ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function DeleteAccountSection() {
  const t = useTranslations();
  const [errors, setErrors] = useState<FormErrors | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirmed = data.get("confirm") === "on";

    const fields: Record<string, string> = {};
    if (!password) fields.password = t("Common.enterYourPassword");
    if (!confirmed) fields.confirm = t("DeleteAccount.confirmRequired");
    if (Object.keys(fields).length > 0) {
      setErrors({ summary: t("Common.checkFields"), fields });
      return;
    }

    setPending(true);
    setErrors(null);
    const { error } = await authClient.deleteUser({ password });
    setPending(false);

    if (!error) {
      window.location.assign("/cuenta/eliminada");
      return;
    }

    if (error.status === 429) {
      setErrors({ summary: t("Common.tooManyAttempts") });
    } else if (
      error.code === "INVALID_PASSWORD" ||
      error.code === "PASSWORD_REQUIRED"
    ) {
      setErrors({
        summary: t("DeleteAccount.cannotDelete"),
        fields: { password: t("DeleteAccount.wrongPassword") },
      });
    } else {
      setErrors({ summary: t("DeleteAccount.genericError") });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{t("DeleteAccount.title")}</CardTitle>
        <CardDescription>{t("DeleteAccount.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">
          {t("DeleteAccount.auditNote")}
        </p>
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex flex-col gap-5"
          aria-label={t("DeleteAccount.formLabel")}
        >
          <FormErrorSummary errors={errors} id="eliminar-cuenta-errores" />
          <div className="flex flex-col gap-2">
            <Label htmlFor="delete-account-password">
              {t("DeleteAccount.passwordLabel")}
            </Label>
            <Input
              id="delete-account-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              aria-invalid={errors?.fields?.password ? true : undefined}
              aria-describedby={
                errors?.fields?.password
                  ? "delete-account-password-error"
                  : undefined
              }
            />
            <FieldError
              id="delete-account-password-error"
              message={errors?.fields?.password}
            />
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <input
                id="delete-account-confirm"
                name="confirm"
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border border-input"
                aria-invalid={errors?.fields?.confirm ? true : undefined}
                aria-describedby={
                  errors?.fields?.confirm
                    ? "delete-account-confirm-error"
                    : undefined
                }
              />
              <Label htmlFor="delete-account-confirm" className="font-normal">
                {t("DeleteAccount.confirmLabel")}
              </Label>
            </div>
            <FieldError
              id="delete-account-confirm-error"
              message={errors?.fields?.confirm}
            />
          </div>
          <Button type="submit" variant="destructive" disabled={pending}>
            {pending
              ? t("DeleteAccount.submitting")
              : t("DeleteAccount.submit")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
