import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "../../components/sign-out-button";
import { requireAccess } from "../../lib/access";

export const metadata: Metadata = { title: "Tu espacio" };

export default async function EstudiantePage() {
  await requireAccess("student.area.enter", "/estudiante");
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold">Tu espacio</h1>
      <p>Aquí prepararás tu movilidad internacional.</p>
      <p>
        <Link href="/cuenta/seguridad" className="underline">
          Seguridad de la cuenta
        </Link>
      </p>
      <div>
        <SignOutButton />
      </div>
    </div>
  );
}
