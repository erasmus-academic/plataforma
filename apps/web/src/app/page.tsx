import Link from "next/link";
import { buttonVariants } from "../components/ui/button";

export default function HomePage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-4xl font-bold">Erasmus Academic</h1>
      <p className="text-lg">
        Plataforma para estudiantes universitarios que preparan una movilidad
        internacional saliente: les dice qué podrían cursar en cada destino y
        qué se les podría reconocer.
      </p>
      <p className="text-muted-foreground">En construcción.</p>
      <div className="flex gap-3">
        <Link href="/registro" className={buttonVariants()}>
          Crear cuenta
        </Link>
        <Link href="/entrar" className={buttonVariants({ variant: "outline" })}>
          Entrar
        </Link>
      </div>
    </div>
  );
}
