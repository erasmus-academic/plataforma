import type messages from "../../../messages/es.json";

export type HomeMessageKey = keyof typeof messages.Home;

/**
 * Architectural/editorial SVG plate variants rendered only as fallback if
 * `src` is `null`. All 17 landing slots below point to curated local `.webp`
 * photography under `apps/web/public/images/landing/`.
 */
export type LandingMediaVariant =
  | "cloister-arches"
  | "campus-courtyard"
  | "reading-room"
  | "study-grid"
  | "syllabus-columns"
  | "corridor-perspective"
  | "editorial-atlas"
  | "faculty-facade"
  | "archive-foliage"
  | "desk-blueprint"
  | "library-stacks"
  | "seminar-hall";

export interface LandingMediaSlot {
  id: string;
  /** Path under `apps/web/public` (e.g. `"/images/landing/hero-01.webp"`) or `null` for the architectural plate. */
  src: string | null;
  altKey: HomeMessageKey;
  variant: LandingMediaVariant;
  objectPosition?: string;
}

export interface HeroSlideConfig extends LandingMediaSlot {
  index: string;
  titleKey: HomeMessageKey;
  captionKey: HomeMessageKey;
  photoBy: string;
  photoSource: string;
}

export interface ShowcaseSceneConfig extends LandingMediaSlot {
  index: string;
  tagKey: HomeMessageKey;
  titleKey: HomeMessageKey;
  captionKey: HomeMessageKey;
  /** Desktop 12-column grid placement for the asymmetric editorial layout. */
  gridClassName: string;
}

export interface CapabilityItemConfig extends LandingMediaSlot {
  index: string;
  titleKey: HomeMessageKey;
  bodyKey: HomeMessageKey;
  captionKey: HomeMessageKey;
}

export interface GuideRowConfig extends LandingMediaSlot {
  index: string;
  href: string;
  tagKey: HomeMessageKey;
  titleKey: HomeMessageKey;
  metaKey: HomeMessageKey;
}

export interface DrawerLinkConfig {
  id: string;
  href: string;
  labelKey: HomeMessageKey;
  index: string;
  media: LandingMediaSlot;
}

/** Centralized motion timings and thresholds for the public landing. */
export const LANDING_MOTION = {
  heroFirstSceneMs: 12_800,
  heroAutoAdvanceMs: 10_500,
  heroTransitionMs: 1_350,
  principlesAutoAdvanceMs: 7_500,
  headerScrolledY: 32,
  headerMinifyScrollY: 80,
  headerFooterHideOffsetPx: 140,
  desktopMinWidthPx: 1024,
  revealRootMargin: "0px 0px -6% 0px",
} as const;

export const HERO_SLIDES = [
  {
    id: "hero-01",
    index: "01",
    src: "/images/landing/hero-01.webp",
    objectPosition: "var(--paris-focus, 62%) 52%",
    variant: "cloister-arches",
    altKey: "heroSlide1Alt",
    titleKey: "heroSlide1Title",
    captionKey: "heroSlide1Caption",
    photoBy: "Guilhem Vellut",
    photoSource:
      "https://commons.wikimedia.org/wiki/File:Maison_Internationale_@_Cit%C3%A9_internationale_universitaire_@_Paris_(32313304432).jpg",
  },
  {
    id: "hero-02",
    index: "02",
    src: "/images/landing/hero-02.webp",
    objectPosition: "42% 50%",
    variant: "campus-courtyard",
    altKey: "heroSlide2Alt",
    titleKey: "heroSlide2Title",
    captionKey: "heroSlide2Caption",
    photoBy: "ESO",
    photoSource: "https://www.eso.org/public/images/esopia00001sites/",
  },
  {
    id: "hero-03",
    index: "03",
    src: "/images/landing/hero-03.webp",
    objectPosition: "85% 0%",
    variant: "reading-room",
    altKey: "heroSlide3Alt",
    titleKey: "heroSlide3Title",
    captionKey: "heroSlide3Caption",
    photoBy: "1904.CC",
    photoSource:
      "https://commons.wikimedia.org/wiki/File:UNIL_Dorigny_Unicentre.jpg",
  },
] as const satisfies readonly HeroSlideConfig[];

export const MANIFESTO_MEDIA: LandingMediaSlot = {
  id: "manifesto-01",
  src: "/images/landing/manifesto-01.webp",
  objectPosition: "50% 45%",
  variant: "desk-blueprint",
  altKey: "manifestoMediaAlt",
};

export const SHOWCASE_INTRO_MEDIA: LandingMediaSlot = {
  id: "showcase-intro",
  src: "/images/landing/showcase-intro.webp",
  objectPosition: "50% 40%",
  variant: "editorial-atlas",
  altKey: "showcaseIntroAlt",
};

export const SHOWCASE_SCENES = [
  {
    id: "showcase-01",
    index: "01",
    src: "/images/landing/showcase-01.webp",
    objectPosition: "50% 48%",
    variant: "study-grid",
    altKey: "showcaseScene1Alt",
    tagKey: "showcaseScene1Tag",
    titleKey: "showcaseScene1Title",
    captionKey: "showcaseScene1Caption",
    gridClassName:
      "md:col-start-1 md:col-span-8 lg:row-start-1 lg:col-start-5 lg:col-span-4",
  },
  {
    id: "showcase-02",
    index: "02",
    src: "/images/landing/showcase-02.webp",
    objectPosition: "50% 42%",
    variant: "corridor-perspective",
    altKey: "showcaseScene2Alt",
    tagKey: "showcaseScene2Tag",
    titleKey: "showcaseScene2Title",
    captionKey: "showcaseScene2Caption",
    gridClassName:
      "md:col-start-5 md:col-span-8 lg:row-start-2 lg:col-start-2 lg:col-span-5",
  },
  {
    id: "showcase-03",
    index: "03",
    src: "/images/landing/showcase-03.webp",
    objectPosition: "50% 42%",
    variant: "syllabus-columns",
    altKey: "showcaseScene3Alt",
    tagKey: "showcaseScene3Tag",
    titleKey: "showcaseScene3Title",
    captionKey: "showcaseScene3Caption",
    gridClassName:
      "md:col-start-1 md:col-span-7 lg:row-start-3 lg:col-start-7 lg:col-span-5",
  },
  {
    id: "showcase-04",
    index: "04",
    src: "/images/landing/showcase-04.webp",
    objectPosition: "50% 45%",
    variant: "faculty-facade",
    altKey: "showcaseScene4Alt",
    tagKey: "showcaseScene4Tag",
    titleKey: "showcaseScene4Title",
    captionKey: "showcaseScene4Caption",
    gridClassName:
      "md:col-start-6 md:col-span-7 lg:row-start-4 lg:col-start-3 lg:col-span-6",
  },
] as const satisfies readonly ShowcaseSceneConfig[];

export const CAPABILITY_ITEMS = [
  {
    id: "capability-01",
    index: "01",
    src: "/images/landing/capability-01.webp",
    objectPosition: "50% 45%",
    variant: "archive-foliage",
    altKey: "capability1Alt",
    titleKey: "capability1Title",
    bodyKey: "capability1Body",
    captionKey: "capability1Caption",
  },
  {
    id: "capability-02",
    index: "02",
    src: "/images/landing/capability-02.webp",
    objectPosition: "50% 45%",
    variant: "syllabus-columns",
    altKey: "capability2Alt",
    titleKey: "capability2Title",
    bodyKey: "capability2Body",
    captionKey: "capability2Caption",
  },
  {
    id: "capability-03",
    index: "03",
    src: "/images/landing/capability-03.webp",
    objectPosition: "50% 45%",
    variant: "study-grid",
    altKey: "capability3Alt",
    titleKey: "capability3Title",
    bodyKey: "capability3Body",
    captionKey: "capability3Caption",
  },
  {
    id: "capability-04",
    index: "04",
    src: "/images/landing/capability-04.webp",
    objectPosition: "50% 52%",
    variant: "seminar-hall",
    altKey: "capability4Alt",
    titleKey: "capability4Title",
    bodyKey: "capability4Body",
    captionKey: "capability4Caption",
  },
] as const satisfies readonly CapabilityItemConfig[];

export const GUIDE_FEATURED_MEDIA: LandingMediaSlot = {
  id: "guides-featured",
  src: "/images/landing/guide-featured.webp",
  objectPosition: "50% 35%",
  variant: "library-stacks",
  altKey: "guidesFeaturedAlt",
};

export const GUIDE_ROWS: readonly GuideRowConfig[] = [
  {
    id: "guide-row-01",
    index: "01",
    href: "/catalogo",
    src: "/images/landing/guide-01.webp",
    objectPosition: "50% 48%",
    variant: "archive-foliage",
    altKey: "guideRow1Alt",
    tagKey: "guideRow1Tag",
    titleKey: "guideRow1Title",
    metaKey: "guideRow1Meta",
  },
  {
    id: "guide-row-02",
    index: "02",
    href: "#plataforma",
    src: "/images/landing/guide-02.webp",
    objectPosition: "50% 42%",
    variant: "desk-blueprint",
    altKey: "guideRow2Alt",
    tagKey: "guideRow2Tag",
    titleKey: "guideRow2Title",
    metaKey: "guideRow2Meta",
  },
  {
    id: "guide-row-03",
    index: "03",
    href: "/registro",
    src: "/images/landing/guide-03.webp",
    objectPosition: "50% 48%",
    variant: "seminar-hall",
    altKey: "guideRow3Alt",
    tagKey: "guideRow3Tag",
    titleKey: "guideRow3Title",
    metaKey: "guideRow3Meta",
  },
] as const;

export const DRAWER_LINKS: readonly DrawerLinkConfig[] = [
  {
    id: "drawer-platform",
    index: "01",
    href: "#plataforma",
    labelKey: "navPlatform",
    media: {
      id: "drawer-media-platform",
      src: "/images/landing/manifesto-01.webp",
      objectPosition: "50% 45%",
      variant: "desk-blueprint",
      altKey: "manifestoMediaAlt",
    },
  },
  {
    id: "drawer-journey",
    index: "02",
    href: "#recorrido",
    labelKey: "navJourney",
    media: SHOWCASE_SCENES[0],
  },
  {
    id: "drawer-principles",
    index: "03",
    href: "#principios",
    labelKey: "navPrinciples",
    media: CAPABILITY_ITEMS[1],
  },
  {
    id: "drawer-catalog",
    index: "04",
    href: "/catalogo",
    labelKey: "navCatalogFull",
    media: GUIDE_FEATURED_MEDIA,
  },
  {
    id: "drawer-signin",
    index: "05",
    href: "/entrar",
    labelKey: "navSignIn",
    media: HERO_SLIDES[1],
  },
  {
    id: "drawer-signup",
    index: "06",
    href: "/registro",
    labelKey: "navSignUp",
    media: HERO_SLIDES[2],
  },
] as const;
