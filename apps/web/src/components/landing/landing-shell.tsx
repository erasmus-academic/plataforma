import { LandingFooter } from "./landing-footer";
import { LandingGuides } from "./landing-guides";
import { LandingHeader } from "./landing-header";
import { LandingHero } from "./landing-hero";
import { LandingManifesto } from "./landing-manifesto";
import { LandingPlatform } from "./landing-platform";
import { LandingPrinciples } from "./landing-principles";
import { LandingShowcase } from "./landing-showcase";

/**
 * Full-bleed editorial frame for the public landing (`/`), providing its own
 * semantic `<header>`, `<main id="contenido" tabIndex={-1}>`, and `<footer>`.
 */
export function LandingShell() {
  return (
    <div className="landing-light-canvas min-h-screen bg-background text-foreground">
      <LandingHeader />
      <main id="contenido" tabIndex={-1} className="focus:outline-none">
        <LandingHero />
        <LandingManifesto />
        <LandingShowcase />
        <LandingPlatform />
        <LandingPrinciples />
        <LandingGuides />
      </main>
      <LandingFooter />
    </div>
  );
}
