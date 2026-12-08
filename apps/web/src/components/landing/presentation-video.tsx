"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { LANDING_MOTION } from "./landing-media";

const VIDEO = "/images/landing/presentation.mp4";
const POSTER = "/images/landing/presentation.webp";
const START_THRESHOLD = 0.6;
const PAUSE_THRESHOLD = 0.25;

type Playback = "poster" | "loading" | "playing" | "paused" | "ended" | "error";

export function PresentationVideo() {
  const t = useTranslations("Home");
  const videoRef = useRef<HTMLVideoElement>(null);
  const attempted = useRef(false);
  const [ready, setReady] = useState(false);
  const [playback, setPlayback] = useState<Playback>("poster");

  const play = useCallback((video: HTMLVideoElement) => {
    attempted.current = true;
    if (!video.hasAttribute("src")) video.src = VIDEO;
    if (video.ended) video.currentTime = 0;
    setPlayback("loading");
    void video.play().catch((error: unknown) => {
      // Leaving the viewport or pressing Pause can interrupt a pending play().
      if (error instanceof DOMException && error.name === "AbortError") return;
      setPlayback(video.error ? "error" : "poster");
    });
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const pause = () => {
      if (!video.paused) video.pause();
    };
    const autoplayPreference = window.matchMedia(
      `(min-width: ${LANDING_MOTION.desktopMinWidthPx}px) and (prefers-reduced-motion: no-preference)`,
    );
    setReady(true);

    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              const entry = entries.at(-1);
              if (!entry || entry.intersectionRatio < PAUSE_THRESHOLD) {
                pause();
              } else if (
                entry.intersectionRatio >= START_THRESHOLD &&
                autoplayPreference.matches &&
                !document.hidden &&
                !attempted.current
              ) {
                play(video);
              }
            },
            { threshold: [PAUSE_THRESHOLD, START_THRESHOLD] },
          );
    observer?.observe(video);

    function onVisibilityChange() {
      if (document.hidden) pause();
    }

    function onPreferenceChange(event: MediaQueryListEvent) {
      if (!event.matches) pause();
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    autoplayPreference.addEventListener("change", onPreferenceChange);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      autoplayPreference.removeEventListener("change", onPreferenceChange);
    };
  }, [play]);

  const canPause = playback === "loading" || playback === "playing";
  const showPoster =
    playback === "poster" || playback === "ended" || playback === "error";
  const buttonLabel = canPause
    ? t("presentationPause")
    : playback === "ended"
      ? t("presentationReplay")
      : playback === "paused"
        ? t("presentationResume")
        : t("presentationPlay");

  return (
    <>
      <div
        aria-hidden="true"
        className="relative aspect-video overflow-hidden border border-border-strong bg-background"
      >
        {/* The illustration is silent. The figure caption provides its HTML equivalent. */}
        <video
          ref={videoRef}
          className="block h-full w-full object-contain"
          poster={POSTER}
          preload="none"
          muted
          playsInline
          onPlaying={() => setPlayback("playing")}
          onPause={(event) => {
            const video = event.currentTarget;
            if (video.paused && !video.ended && !video.error) {
              setPlayback("paused");
            }
          }}
          onEnded={() => setPlayback("ended")}
          onError={() => setPlayback("error")}
        />
        {showPoster ? (
          // Also restore the supplied final frame when the media ends or fails.
          // biome-ignore lint/performance/noImgElement: This is the same optimized URL as the native video poster.
          <img
            src={POSTER}
            alt=""
            width={1280}
            height={720}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          />
        ) : null}
      </div>
      {ready && playback !== "error" ? (
        <button
          type="button"
          className="mt-3 min-h-11 cursor-pointer rounded-sm border border-border-control px-3 text-sm font-medium text-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          onClick={() => {
            const video = videoRef.current;
            if (!video) return;
            if (canPause) video.pause();
            else play(video);
          }}
        >
          {buttonLabel}
        </button>
      ) : null}
      {playback === "error" ? (
        <p role="status" className="mt-3 text-sm text-ink-2">
          {t("presentationUnavailable")}
        </p>
      ) : null}
    </>
  );
}
