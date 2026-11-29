"use client";

import Link from "next/link";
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

const WRONG_PASSWORD: FormErrors = {
  summary: "No hemos podido continuar.",
  fields: { password: "La contraseña no es correcta." },
};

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
        summary: "Revisa los campos marcados.",
        fields: { password: "Escribe tu contraseña." },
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
          ? { summary: "Demasiados intentos. Espera un momento." }
          : WRONG_PASSWORD,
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
        summary: "Revisa los campos marcados.",
        fields: { code: "Escribe el código de 6 dígitos." },
      });
      return;
    }
    setPending(true);
    setErrors(null);
    const { error } = await authClient.twoFactor.verifyTotp({ code });
    setPending(false);
    if (error) {
      setErrors({
        summary: "No hemos podido activar la verificación.",
        fields: {
          code: "El código no es correcto o ha caducado. Prueba con el siguiente.",
        },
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
        summary: "Revisa los campos marcados.",
        fields: { password: "Escribe tu contraseña." },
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
          ? { summary: "Demasiados intentos. Espera un momento." }
          : WRONG_PASSWORD,
      );
      return;
    }
    setPhase({ name: "off" });
  }

  return (
    <div className="flex flex-col gap-6">
      {teamReason && phase.name !== "on" && phase.name !== "backup" && (
        <Alert>
          <AlertTitle as="h2">Verificación en dos pasos obligatoria</AlertTitle>
          <AlertDescription>
            El back-office del equipo exige tener activada la verificación en
            dos pasos. Actívala aquí y vuelve a intentarlo.
          </AlertDescription>
        </Alert>
      )}

      {phase.name === "off" && (
        <Card>
          <CardHeader>
            <CardTitle as="h1">Seguridad de la cuenta</CardTitle>
            <CardDescription>
              La verificación en dos pasos añade un código de tu aplicación de
              autenticación a tu contraseña.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={onEnable}
              noValidate
              className="flex flex-col gap-5"
              aria-label="Activar la verificación en dos pasos"
            >
              <FormErrorSummary errors={errors} id="activar-errores" />
              <PasswordField errors={errors} />
              <Button type="submit" disabled={pending}>
                {pending ? "Activando…" : "Activar verificación en dos pasos"}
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
            <CardTitle as="h1">Verificación en dos pasos activada</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert variant="destructive">
              <AlertTitle as="h2">Guarda estos códigos ahora</AlertTitle>
              <AlertDescription>
                Solo se muestran esta vez. Cada código sirve una sola vez para
                entrar si pierdes tu aplicación de autenticación. Guárdalos en
                un lugar seguro, por ejemplo un gestor de contraseñas.
              </AlertDescription>
            </Alert>
            <ul
              aria-label="Códigos de respaldo"
              className="grid grid-cols-2 gap-2 font-mono text-sm"
            >
              {phase.backupCodes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
            <div>
              <Button type="button" onClick={() => setPhase({ name: "on" })}>
                Ya los he guardado
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {phase.name === "on" && (
        <Card>
          <CardHeader>
            <CardTitle as="h1">Seguridad de la cuenta</CardTitle>
            <CardDescription>
              La verificación en dos pasos está activada.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {teamReason && (
              <p>
                <Link href="/equipo" className="underline">
                  Ir al back-office del equipo
                </Link>
              </p>
            )}
            <form
              onSubmit={onDisable}
              noValidate
              className="flex flex-col gap-5"
              aria-label="Desactivar la verificación en dos pasos"
            >
              <FormErrorSummary errors={errors} id="desactivar-errores" />
              <PasswordField errors={errors} />
              <div>
                <Button type="submit" variant="destructive" disabled={pending}>
                  {pending
                    ? "Desactivando…"
                    : "Desactivar verificación en dos pasos"}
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
  const message = errors?.fields?.password;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="password">Contraseña</Label>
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
        <CardTitle as="h1">Activar la verificación en dos pasos</CardTitle>
        <CardDescription>
          Añade la cuenta en tu aplicación de autenticación y escribe el código
          que te muestre.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {qr && (
          // biome-ignore lint/performance/noImgElement: a data URL, nothing to optimize
          <img
            src={qr}
            width={224}
            height={224}
            alt="Código QR para añadir la cuenta a tu aplicación de autenticación. Si no puedes escanearlo, usa la clave de texto de abajo."
          />
        )}
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">
            Clave para introducir a mano en la aplicación
          </p>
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
          aria-label="Confirmar el código"
        >
          <FormErrorSummary errors={errors} id="confirmar-errores" />
          <div className="flex flex-col gap-2">
            <Label htmlFor="code">Código de 6 dígitos</Label>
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
            {pending ? "Comprobando…" : "Confirmar y activar"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
