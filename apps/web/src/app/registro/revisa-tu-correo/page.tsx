import type { Metadata } from "next";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../../components/ui/card";

export const metadata: Metadata = { title: "Revisa tu correo" };

export default function RevisaTuCorreoPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">Revisa tu correo</CardTitle>
        <CardDescription>
          Te hemos enviado un enlace para confirmar tu correo electrónico.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>
          Ábrelo para activar tu cuenta. Hasta que lo hagas no podrás entrar. Si
          no lo encuentras, mira en la carpeta de correo no deseado.
        </p>
        <p>
          <Link href="/entrar" className="underline">
            Ir a entrar
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
