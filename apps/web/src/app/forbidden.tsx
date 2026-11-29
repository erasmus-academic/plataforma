import Link from "next/link";
import { buttonVariants } from "../components/ui/button";

export default function Forbidden() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold">No tienes acceso a esta página</h1>
      <p>Tu cuenta no tiene permiso para ver esta sección.</p>
      <div>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Volver al inicio
        </Link>
      </div>
    </div>
  );
}
