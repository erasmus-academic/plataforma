"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { authClient } from "../lib/auth-client";
import { safeNextPath } from "../lib/safe-redirect";
import { FieldError, FormErrorSummary, type FormErrors } from "./form-error";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

// Same text for every failure: it must not reveal whether an email exists,
// is unverified, or has a different password.
const GENERIC_ERROR =
  "No hemos podido iniciar sesión. Comprueba el correo y la contraseña, y que hayas confirmado tu correo electrónico.";

/** `next` is already sanitized by the page; it is checked again before using it. */
export function SignInForm({ next }: { next: string }) {
  const [errors, setErrors] = useState<FormErrors | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");

    const fields: Record<string, string> = {};
    if (!email) fields.email = "Escribe tu correo electrónico.";
    if (!password) fields.password = "Escribe tu contraseña.";
    if (Object.keys(fields).length > 0) {
      setErrors({ summary: "Revisa los campos marcados.", fields });
      return;
    }

    setPending(true);
    setErrors(null);
    // With a second factor enabled, the client plugin redirects to the
    // verification page instead of resolving with a session.
    const { data: result, error } = await authClient.signIn.email({
      email,
      password,
    });
    if (error) {
      setPending(false);
      setErrors({
        summary:
          error.status === 429
            ? "Demasiados intentos. Espera un momento y vuelve a probar."
            : GENERIC_ERROR,
      });
      return;
    }
    if (result && "twoFactorRedirect" in result && result.twoFactorRedirect) {
      return; // The client is navigating to the verification page.
    }
    // Full navigation so the server renders the next page with the new session.
    window.location.assign(safeNextPath(next));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">Entrar</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex flex-col gap-5"
          aria-label="Entrar"
        >
          <FormErrorSummary errors={errors} id="entrar-errores" />
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Correo electrónico</Label>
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
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Contraseña</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              aria-invalid={errors?.fields?.password ? true : undefined}
              aria-describedby={
                errors?.fields?.password ? "password-error" : undefined
              }
            />
            <FieldError
              id="password-error"
              message={errors?.fields?.password}
            />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? "Entrando…" : "Entrar"}
          </Button>
          <p className="text-sm">
            ¿No tienes cuenta?{" "}
            <Link href="/registro" className="underline">
              Crear cuenta
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
