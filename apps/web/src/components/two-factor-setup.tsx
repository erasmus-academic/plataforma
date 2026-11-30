"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import QRCode from "qrcode";
import { type FormEvent, useEffect, useState } from "react";
import { authClient } from "../lib/auth-client";
import { FieldError, FormErrorSummary, type FormErrors } from "./form-error";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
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

type Enrollment = { secret: string; totpUri: string; backupCodes: string[] };

type Phase =
  | { name: "off" }
  | { name: "scan"; enrollment: Enrollment }
  | { name: "backup"; backupCodes: string[] }
  | { name: "on" };

function secretFromUri(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

export function TwoFactorSetup({
  mfaEnabled,
  teamReason,
}: {
  mfaEnabled: boolean;
  /** The user was sent here because the team area requires a second factor. */
  teamReason: boolean;
}) {
  const t = useTranslations();
  const wrongPassword: FormErrors = {
    summary: t("TwoFactorSetup.cannotContinue"),
    fields: { password: t("TwoFactorSetup.wrongPassword") },
  };
  const [phase, setPhase] = useState<Phase>(
    mfaEnabled ? { name: "on" } : { name: "off" },
  );
  const [errors, setErrors] = useState<FormErrors | null>(null);
  const [pending, setPending] = useState(false);

  async function onEnable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(
      new FormData(event.currentTarget).get("password") ?? "",
    );
    if (!password) {
      setErrors({
        summary: t("Common.checkFields"),
        fields: { password: t("Common.enterYourPassword") },
      });
      return;
    }
    setPending(true);
    setErrors(null);
    const { data, error } = await authClient.twoFactor.enable({
      password,
      method: "totp",
    });
    setPending(false);
    if (error || !data || data.method !== "totp") {
      setErrors(
        error?.status === 429
          ? { summary: t("Common.tooManyAttemptsShort") }
          : wrongPassword,
      );
      return;
    }
    setPhase({
      name: "scan",
      enrollment: {
        secret: secretFromUri(data.totpURI),
        totpUri: data.totpURI,
        backupCodes: data.backupCodes,
      },
    });
  }

  async function onVerify(event: FormEvent<HTMLFormElement>, backup: string[]) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "")
      .replace(/\s/g, "")
      .trim();
    if (!code) {
      setErrors({
        summary: t("Common.checkFields"),
        fields: { code: t("Common.enterCode6") },
      });
      return;
    }
    setPending(true);
    setErrors(null);
    const { error } = await authClient.twoFactor.verifyTotp({ code });
    setPending(false);
    if (error) {
      setErrors({
        summary: t("TwoFactorSetup.activationFailed"),
        fields: { code: t("TwoFactorSetup.codeWrongTryNext") },
      });
      return;
    }
    setPhase({ name: "backup", backupCodes: backup });
  }

  async function onDisable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(
      new FormData(event.currentTarget).get("password") ?? "",
    );
    if (!password) {
      setErrors({
        summary: t("Common.checkFields"),
        fields: { password: t("Common.enterYourPassword") },
      });
      return;
    }
    setPending(true);
    setErrors(null);
    const { error } = await authClient.twoFactor.disable({ password });
    setPending(false);
    if (error) {
      setErrors(
        error.status === 429
          ? { summary: t("Common.tooManyAttemptsShort") }
          : wrongPassword,
      );
      return;
    }
    setPhase({ name: "off" });
  }

  return (
    <div className="flex flex-col gap-6">
      {teamReason && phase.name !== "on" && phase.name !== "backup" && (
        <Alert>
          <AlertTitle as="h2">
            {t("TwoFactorSetup.teamRequiredTitle")}
          </AlertTitle>
          <AlertDescription>
            {t("TwoFactorSetup.teamRequiredBody")}
          </AlertDescription>
        </Alert>
      )}

      {phase.name === "off" && (
        <Card>
          <CardHeader>
            <CardTitle as="h1">{t("TwoFactorSetup.title")}</CardTitle>
            <CardDescription>
              {t("TwoFactorSetup.offDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={onEnable}
              noValidate
              className="flex flex-col gap-5"
              aria-label={t("TwoFactorSetup.enableFormLabel")}
            >
              <FormErrorSummary errors={errors} id="activar-errores" />
              <PasswordField errors={errors} />
              <Button type="submit" disabled={pending}>
                {pending
                  ? t("TwoFactorSetup.enabling")
                  : t("TwoFactorSetup.enable")}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {phase.name === "scan" && (
        <ScanStep
          enrollment={phase.enrollment}
          errors={errors}
          pending={pending}
          onSubmit={(event) => onVerify(event, phase.enrollment.backupCodes)}
        />
      )}

      {phase.name === "backup" && (
        <Card>
          <CardHeader>
            <CardTitle as="h1">{t("TwoFactorSetup.enabledTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert variant="destructive">
              <AlertTitle as="h2">
                {t("TwoFactorSetup.saveCodesTitle")}
              </AlertTitle>
              <AlertDescription>
                {t("TwoFactorSetup.saveCodesBody")}
              </AlertDescription>
            </Alert>
            <ul
              aria-label={t("TwoFactorSetup.backupCodesLabel")}
              className="grid grid-cols-2 gap-2 font-mono text-sm"
            >
              {phase.backupCodes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
            <div>
              <Button type="button" onClick={() => setPhase({ name: "on" })}>
                {t("TwoFactorSetup.savedCodes")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {phase.name === "on" && (
        <Card>
          <CardHeader>
            <CardTitle as="h1">{t("TwoFactorSetup.title")}</CardTitle>
            <CardDescription>
              {t("TwoFactorSetup.onDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {teamReason && (
              <p>
                <Link href="/equipo" className="underline">
                  {t("TwoFactorSetup.teamLink")}
                </Link>
              </p>
            )}
            <form
              onSubmit={onDisable}
              noValidate
              className="flex flex-col gap-5"
              aria-label={t("TwoFactorSetup.disableFormLabel")}
            >
              <FormErrorSummary errors={errors} id="desactivar-errores" />
              <PasswordField errors={errors} />
              <div>
                <Button type="submit" variant="destructive" disabled={pending}>
                  {pending
                    ? t("TwoFactorSetup.disabling")
                    : t("TwoFactorSetup.disable")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function PasswordField({ errors }: { errors: FormErrors | null }) {
  const t = useTranslations("Common");
  const message = errors?.fields?.password;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="password">{t("passwordLabel")}</Label>
      <Input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? "password-error" : undefined}
      />
      <FieldError id="password-error" message={message} />
    </div>
  );
}

function ScanStep({
  enrollment,
  errors,
  pending,
  onSubmit,
}: {
  enrollment: Enrollment;
  errors: FormErrors | null;
  pending: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const t = useTranslations();
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(enrollment.totpUri, { margin: 2, width: 224 }).then(
      (url) => {
        if (!cancelled) setQr(url);
      },
      () => {
        // Without the image the user can still type the secret.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enrollment.totpUri]);

  const message = errors?.fields?.code;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">{t("TwoFactorSetup.scanTitle")}</CardTitle>
        <CardDescription>{t("TwoFactorSetup.scanDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {qr && (
          // biome-ignore lint/performance/noImgElement: a data URL, nothing to optimize
          <img
            src={qr}
            width={224}
            height={224}
            alt={t("TwoFactorSetup.qrAlt")}
          />
        )}
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">{t("TwoFactorSetup.manualKey")}</p>
          <code
            data-testid="totp-secret"
            className="select-all break-all rounded-md bg-muted px-3 py-2 font-mono text-sm"
          >
            {enrollment.secret}
          </code>
        </div>
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex flex-col gap-5"
          aria-label={t("TwoFactorSetup.confirmFormLabel")}
        >
          <FormErrorSummary errors={errors} id="confirmar-errores" />
          <div className="flex flex-col gap-2">
            <Label htmlFor="code">{t("Common.code6Label")}</Label>
            <Input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              aria-invalid={message ? true : undefined}
              aria-describedby={message ? "code-error" : undefined}
            />
            <FieldError id="code-error" message={message} />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? t("Common.checking") : t("TwoFactorSetup.confirm")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
