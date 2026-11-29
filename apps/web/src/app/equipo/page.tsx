import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "../../components/sign-out-button";
import { requireAccess } from "../../lib/access";

export const metadata: Metadata = { title: "Back-office del equipo" };

export default async function EquipoPage() {
  await requireAccess("team.backoffice.enter", "/equipo");
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold">Back-office del equipo</h1>
      <p>Esta zona es solo para el equipo.</p>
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
