import type { Metadata } from "next";
import Link from "next/link";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: {
      default: t("Common.appName"),
      template: t("Layout.titleTemplate"),
    },
    description: t("Layout.description"),
  };
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = await getTranslations();
  return (
    <html lang="es">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <NextIntlClientProvider>
          <a
            href="#contenido"
            className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:outline-2 focus:outline-ring"
          >
            {t("Layout.skipToContent")}
          </a>
          <header className="border-b">
            <div className="mx-auto flex max-w-3xl items-center px-6 py-4">
              <Link
                href="/"
                className="rounded-md font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {t("Common.appName")}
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
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
