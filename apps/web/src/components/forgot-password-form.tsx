"use client";

import Link from "next/link";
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

export function ForgotPasswordForm() {
  const t = useTranslations();
  const [errors, setErrors] = useState<FormErrors | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(
      new FormData(event.currentTarget).get("email") ?? "",
    ).trim();

    if (!email) {
      setErrors({
        summary: t("Common.checkFields"),
        fields: { email: t("Common.enterEmail") },
      });
      return;
    }

    setPending(true);
    setErrors(null);
    const { error } = await authClient.requestPasswordReset({
      email,
      redirectTo: "/restablecer-contrasena",
    });
    setPending(false);

    if (error?.status === 429) {
      setErrors({ summary: t("Common.tooManyAttempts") });
      return;
    }
    if (error?.code === "INVALID_EMAIL") {
      setErrors({
        summary: t("SignUp.invalidEmailSummary"),
        fields: { email: t("SignUp.invalidEmailField") },
      });
      return;
    }
    // Always show the same neutral confirmation so the form never reveals
    // whether an email address is registered (S-05).
    setSent(true);
  }

  if (sent) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1">{t("ForgotPassword.sentTitle")}</CardTitle>
          <CardDescription>
            {t("ForgotPassword.sentDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p>{t("ForgotPassword.sentBody")}</p>
          <p className="text-sm">
            <Link href="/entrar" className="underline">
              {t("ForgotPassword.backToSignIn")}
            </Link>
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">{t("ForgotPassword.title")}</CardTitle>
        <CardDescription>{t("ForgotPassword.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex flex-col gap-5"
          aria-label={t("ForgotPassword.title")}
        >
          <FormErrorSummary errors={errors} id="recuperar-errores" />
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">{t("Common.emailLabel")}</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              aria-invalid={errors?.fields?.email ? true : undefined}
              aria-describedby={
                errors?.fields?.email ? "email-error" : undefined
              }
            />
            <FieldError id="email-error" message={errors?.fields?.email} />
          </div>
          <Button type="submit" disabled={pending}>
            {pending
              ? t("ForgotPassword.submitting")
              : t("ForgotPassword.submit")}
          </Button>
          <p className="text-sm">
            <Link href="/entrar" className="underline">
              {t("ForgotPassword.backToSignIn")}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
