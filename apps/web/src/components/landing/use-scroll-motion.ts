"use client";

import { type RefObject, useEffect, useState } from "react";
import { LANDING_MOTION } from "./landing-media";

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

type ScrollFrameCallback = () => void;

const subscribers = new Set<ScrollFrameCallback>();
let rafId: number | null = null;
let listenersBound = false;

function flushScrollFrame() {
  rafId = null;
  for (const callback of subscribers) {
    callback();
  }
}

function scheduleScrollFrame() {
  if (rafId !== null || typeof window === "undefined") return;
  rafId = window.requestAnimationFrame(flushScrollFrame);
}

function bindWindowListeners() {
  if (listenersBound || typeof window === "undefined") return;
  window.addEventListener("scroll", scheduleScrollFrame, { passive: true });
  window.addEventListener("resize", scheduleScrollFrame, { passive: true });
  listenersBound = true;
}

function unbindWindowListeners() {
  if (!listenersBound || typeof window === "undefined") return;
  window.removeEventListener("scroll", scheduleScrollFrame);
  window.removeEventListener("resize", scheduleScrollFrame);
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  listenersBound = false;
}

/**
 * Registers a callback on the shared passive `scroll` + `resize` rAF loop.
 * Executes once immediately so initial layout matches current scroll position.
 */
export function subscribeScrollFrame(
  callback: ScrollFrameCallback,
): () => void {
  if (typeof window === "undefined") return () => {};
  subscribers.add(callback);
  bindWindowListeners();
  scheduleScrollFrame();
  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0) {
      unbindWindowListeners();
    }
  };
}

/** Respects `prefers-reduced-motion: reduce` reactively on the client. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return reduced;
}

/** Tracks whether the viewport meets the desktop editorial breakpoint (>=1280px). */
export function useIsEditorialDesktop(): boolean {
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia(
      `(min-width: ${LANDING_MOTION.desktopMinWidthPx}px)`,
    );
    const update = () => setDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return desktop;
}

export interface ScrollScrubContext {
  viewportWidth: number;
  viewportHeight: number;
  scrollY: number;
  reducedMotion: boolean;
}

/**
 * Drives GPU-only DOM mutations (`transform`, `opacity`, `clipPath`) from a
 * single shared rAF scroll loop without per-frame React re-renders.
 */
export function useScrollScrub<T extends HTMLElement>(
  ref: RefObject<T | null>,
  onFrame: (element: T, ctx: ScrollScrubContext) => void,
  enabled = true,
): void {
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    if (!element || typeof window === "undefined") return;

    const run = () => {
      const current = ref.current;
      if (!current) return;
      onFrame(current, {
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        scrollY: window.scrollY,
        reducedMotion,
      });
    };

    if (reducedMotion) {
      run();
      return;
    }

    return subscribeScrollFrame(run);
  }, [ref, onFrame, enabled, reducedMotion]);
}

/** One-shot IntersectionObserver hook for line-by-line typography reveals. */
export function useRevealOnce<T extends HTMLElement>(
  ref: RefObject<T | null>,
): boolean {
  const reducedMotion = usePrefersReducedMotion();
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (reducedMotion) {
      setRevealed(true);
      return;
    }
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        rootMargin: LANDING_MOTION.revealRootMargin,
        threshold: 0.01,
      },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, reducedMotion]);

  return revealed;
}
