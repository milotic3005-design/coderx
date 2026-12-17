"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Progressive-enhancement entrance motion, built on the browser's own Web Animations API
 * (no animation library). `[data-aero-hero]` elements rise in with a 0.08s stagger on load;
 * `[data-aero-card]` children of each `[data-aero-group]` rise in with a 0.15s stagger the
 * first time the group scrolls into view. Skipped entirely when the user prefers reduced motion,
 * and the content is always visible before scripts run.
 */
const EASE = "cubic-bezier(0.215, 0.61, 0.355, 1)"; // close to GSAP's power3.out

function rise(el: Element, delay: number, distance: number, duration: number) {
  if (!(el instanceof HTMLElement) || typeof el.animate !== "function") return;
  el.animate(
    [
      { opacity: 0, transform: `translateY(${distance}px)` },
      { opacity: 1, transform: "translateY(0)" },
    ],
    { duration, delay, easing: EASE, fill: "backwards" },
  );
}

export function AeroMotion({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    el.querySelectorAll("[data-aero-hero]").forEach((node, i) => rise(node, i * 80, 16, 650));

    const groups = Array.from(el.querySelectorAll<HTMLElement>("[data-aero-group]"));
    if (!groups.length || typeof IntersectionObserver === "undefined") return;

    const viewportH = window.innerHeight;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          io.unobserve(entry.target);
          entry.target.querySelectorAll("[data-aero-card]").forEach((card, i) => rise(card, i * 150, 18, 600));
        }
      },
      // Fire when the group's top passes 86% of the viewport height, like ScrollTrigger's "top 86%".
      { rootMargin: "0px 0px -14% 0px" },
    );
    for (const g of groups) {
      // Groups already on screen at load are left alone so nothing visible flickers out and back in.
      if (g.getBoundingClientRect().top < viewportH * 0.86) continue;
      io.observe(g);
    }
    return () => io.disconnect();
  }, []);

  return <div ref={rootRef}>{children}</div>;
}
