import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Erasmus Academic",
    template: "%s · Erasmus Academic",
  },
  description:
    "Plataforma para estudiantes universitarios que preparan una movilidad internacional saliente.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:outline-2 focus:outline-ring"
        >
          Saltar al contenido
        </a>
        <header className="border-b">
          <div className="mx-auto flex max-w-3xl items-center px-6 py-4">
            <Link
              href="/"
              className="rounded-md font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Erasmus Academic
            </Link>
          </div>
        </header>
        <main
          id="contenido"
          tabIndex={-1}
          className="mx-auto max-w-3xl px-6 py-12 focus:outline-none"
        >
          {children}
        </main>
      </body>
    </html>
  );
}
