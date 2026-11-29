"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { authClient } from "../lib/auth-client";
import { FieldError, FormErrorSummary, type FormErrors } from "./form-error";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function SignUpForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<FormErrors | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");

    const fields: Record<string, string> = {};
    if (!email) fields.email = "Escribe tu correo electrónico.";
    if (!password) fields.password = "Escribe una contraseña.";
    if (Object.keys(fields).length > 0) {
      setErrors({ summary: "Revisa los campos marcados.", fields });
      return;
    }

    setPending(true);
    setErrors(null);
    // No name is collected; the server stores an empty one.
    const { error } = await authClient.signUp.email({
      email,
      password,
      name: "",
      callbackURL: "/estudiante",
    });
    setPending(false);

    if (!error) {
      router.push("/registro/revisa-tu-correo");
      return;
    }
    if (error.code === "PASSWORD_TOO_SHORT") {
      setErrors({
        summary: "La contraseña no cumple los requisitos.",
        fields: { password: "La contraseña es demasiado corta." },
      });
    } else if (error.code === "PASSWORD_TOO_LONG") {
      setErrors({
        summary: "La contraseña no cumple los requisitos.",
        fields: { password: "La contraseña es demasiado larga." },
      });
    } else if (error.code === "INVALID_EMAIL") {
      setErrors({
        summary: "El correo electrónico no es válido.",
        fields: { email: "Escribe un correo electrónico válido." },
      });
    } else if (error.status === 429) {
      setErrors({
        summary: "Demasiados intentos. Espera un momento y vuelve a probar.",
      });
    } else {
      setErrors({
        summary:
          "No hemos podido crear la cuenta. Revisa los datos y vuelve a intentarlo.",
      });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">Crear cuenta</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex flex-col gap-5"
          aria-label="Crear cuenta"
        >
          <FormErrorSummary errors={errors} id="registro-errores" />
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
              autoComplete="new-password"
              required
              aria-invalid={errors?.fields?.password ? true : undefined}
              aria-describedby={
                errors?.fields?.password
                  ? "password-help password-error"
                  : "password-help"
              }
            />
            <p id="password-help" className="text-sm text-muted-foreground">
              Mínimo 10 caracteres.
            </p>
            <FieldError
              id="password-error"
              message={errors?.fields?.password}
            />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? "Creando cuenta…" : "Crear cuenta"}
          </Button>
          <p className="text-sm">
            ¿Ya tienes cuenta?{" "}
            <Link href="/entrar" className="underline">
              Entrar
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
