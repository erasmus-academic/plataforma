"use client";

import { useState } from "react";
import { cn } from "../../lib/utils";
import { LandingFooter } from "./landing-footer";
import { LandingGuides } from "./landing-guides";
import { LandingHeader } from "./landing-header";
import { LandingHero } from "./landing-hero";
import { LandingManifesto } from "./landing-manifesto";
import { LandingPlatform } from "./landing-platform";
import { LandingPrinciples } from "./landing-principles";
import { LandingShowcase } from "./landing-showcase";
import {
  usePrefersReducedMotion,
  useSmoothDesktopWheel,
} from "./use-scroll-motion";

/**
 * Full-bleed editorial frame for the public landing (`/`), providing its own
 * semantic `<header>`, `<main id="contenido" tabIndex={-1}>`, and `<footer>`.
 * Uses `overflow-x-clip` (never `overflow-x-hidden`) so all `position: sticky`
 * choreographies inside `<main>` and `<LandingFooter>` remain active.
 */
export function LandingShell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  useSmoothDesktopWheel(!drawerOpen);

  return (
    <div className="landing-light-canvas min-h-screen overflow-x-clip bg-stone text-foreground">
      <LandingHeader
        drawerOpen={drawerOpen}
        onDrawerOpenChange={setDrawerOpen}
      />

      <div
        className={cn(
          !reducedMotion &&
            "transition-transform duration-1000 ease-[cubic-bezier(0.76,0,0.24,1)]",
          drawerOpen && !reducedMotion && "lg:translate-y-[120px]",
        )}
      >
        <main
          id="contenido"
          tabIndex={-1}
          data-landing-main="true"
          className="relative z-20 overflow-x-clip bg-stone focus:outline-none"
        >
          <LandingHero />
          <LandingManifesto />
          <LandingShowcase />
          <LandingPlatform />
          <LandingPrinciples />
          <LandingGuides />
        </main>
        <LandingFooter />
      </div>
    </div>
  );
}
