"use client";

import { useEffect, useRef } from "react";
import type { Track } from "@/lib/drop";

/**
 * Plays the jump-or-stairs moment once, the first time the chart is in view, and again on Replay.
 * The server renders the final picture; CSS holds the start pose until this runs (see `.drop` in globals.css),
 * so the page is complete without JavaScript and with reduced motion. If this runs only after the CSS fail-safe has
 * already released the start pose (a slow or failed load), the final picture stays and only Replay plays it.
 * Only transform and opacity move.
 */
export function DropPlayer({ tracks }: { tracks: Track[] }) {
  const ref = useRef<HTMLButtonElement>(null);
  const live = useRef<Animation[]>([]);
  const watch = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    const root = ref.current?.closest<HTMLElement>("[data-drop]");
    if (!root) return;
    const store = live;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || released(root)) {
      root.dataset.drop = "done";
      return;
    }
    root.dataset.drop = "armed"; // alive: hold the start pose until the chart is in view, with no fail-safe timer
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          play(root, tracks, store);
        }
      },
      { threshold: 0.4 },
    );
    io.observe(root.querySelector("[data-drop-plot]") ?? root);
    watch.current = io;
    return () => {
      io.disconnect();
      stop(store);
      if (root.dataset.drop !== "done") root.dataset.drop = "done"; // never leave a hidden start pose behind
    };
  }, [tracks]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => {
        watch.current?.disconnect(); // a Replay before the first view counts as that view
        const root = ref.current?.closest<HTMLElement>("[data-drop]");
        if (root) play(root, tracks, live);
      }}
      className="drop-replay press relative inline-flex min-h-7 shrink-0 items-center gap-1 rounded-pill border border-line-strong px-2.5 py-1 text-caption text-ink before:absolute before:-inset-2 before:content-[''] hover:border-exit hover:text-exit"
    >
      <span aria-hidden="true">↻</span> Replay
    </button>
  );
}

/** True when the CSS fail-safe (drop-release in globals.css) has already shown the final picture. */
function released(root: HTMLElement): boolean {
  return root.getAnimations({ subtree: true }).some((a) => (a as CSSAnimation).animationName === "drop-release" && a.playState === "finished");
}

function stop(store: { current: Animation[] }) {
  for (const a of store.current) a.cancel();
  store.current = [];
}

function play(root: HTMLElement, tracks: Track[], store: { current: Animation[] }) {
  stop(store);
  root.dataset.drop = "run";
  const anims: Animation[] = [];
  for (const tr of tracks) {
    const first = tr.frames[0].t;
    const dur = Math.max(1, tr.frames[tr.frames.length - 1].t - first);
    const kf: Keyframe[] = tr.frames.map((f) => {
      const k: Keyframe = { offset: (f.t - first) / dur, easing: f.easing ?? "linear" };
      if (f.transform !== undefined) k.transform = f.transform;
      if (f.opacity !== undefined) k.opacity = f.opacity;
      return k;
    });
    root.querySelectorAll<Element>(`[data-drop-el="${tr.el}"]`).forEach((el) => anims.push(el.animate(kf, { delay: first, duration: dur, fill: "both" })));
  }
  store.current = anims;
  Promise.all(anims.map((a) => a.finished))
    .then(() => {
      if (store.current !== anims) return;
      root.dataset.drop = "done";
      stop(store);
    })
    .catch(() => {});
}
