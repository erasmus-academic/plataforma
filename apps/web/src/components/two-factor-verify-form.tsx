"use client";

import { type FormEvent, useState } from "react";
import { authClient } from "../lib/auth-client";
import { safeNextPath } from "../lib/safe-redirect";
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

/** `next` is already sanitized by the page; it is checked again before using it. */
export function TwoFactorVerifyForm({ next }: { next: string }) {
  const [useBackup, setUseBackup] = useState(false);
  const [errors, setErrors] = useState<FormErrors | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "")
      .replace(/\s/g, "")
      .trim();
    if (!code) {
      setErrors({
        summary: "Revisa los campos marcados.",
        fields: {
          code: useBackup
            ? "Escribe un código de respaldo."
            : "Escribe el código de 6 dígitos.",
        },
      });
      return;
    }
    setPending(true);
    setErrors(null);
    const { error } = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code })
      : await authClient.twoFactor.verifyTotp({ code });
    if (error) {
      setPending(false);
      setErrors(
        error.status === 429
          ? { summary: "Demasiados intentos. Espera un momento." }
          : {
              summary: "No hemos podido verificar el código.",
              fields: {
                code: "El código no es correcto o ha caducado. Si ha pasado mucho tiempo, vuelve a entrar.",
              },
            },
      );
      return;
    }
    window.location.assign(safeNextPath(next));
  }

  const message = errors?.fields?.code;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">Verificación en dos pasos</CardTitle>
        <CardDescription>
          {useBackup
            ? "Escribe uno de tus códigos de respaldo. Cada uno sirve una sola vez."
            : "Escribe el código de 6 dígitos de tu aplicación de autenticación."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex flex-col gap-5"
          aria-label="Verificación en dos pasos"
        >
          <FormErrorSummary errors={errors} id="verificacion-errores" />
          <div className="flex flex-col gap-2">
            <Label htmlFor="code">
              {useBackup ? "Código de respaldo" : "Código de 6 dígitos"}
            </Label>
            <Input
              key={useBackup ? "backup" : "totp"}
              id="code"
              name="code"
              inputMode={useBackup ? "text" : "numeric"}
              autoComplete="one-time-code"
              required
              aria-invalid={message ? true : undefined}
              aria-describedby={message ? "code-error" : undefined}
            />
            <FieldError id="code-error" message={message} />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? "Comprobando…" : "Verificar"}
          </Button>
          <Button
            type="button"
            variant="link"
            className="self-start px-0"
            onClick={() => {
              setUseBackup((value) => !value);
              setErrors(null);
            }}
          >
            {useBackup
              ? "Usar el código de la aplicación"
              : "Usar un código de respaldo"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
