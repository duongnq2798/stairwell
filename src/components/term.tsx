"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { GLOSSARY, type GlossaryKey } from "@/lib/glossary";

/**
 * A word with its plain meaning one tap away: dotted underline, a small note on hover, focus or tap.
 * Escape or a tap elsewhere closes it. The note is a real element (role="note"), read after the word.
 */
export function Term({ k, children }: { k: GlossaryKey; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const note = useRef<HTMLSpanElement>(null);

  // Keep the note inside the screen: centred on the word, nudged in from either edge.
  useLayoutEffect(() => {
    const el = note.current;
    if (!open || !el) return;
    el.style.setProperty("--shift", "0px");
    const r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const dx = r.left < 8 ? 8 - r.left : r.right > vw - 8 ? vw - 8 - r.right : 0;
    el.style.setProperty("--shift", `${dx}px`);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <span ref={ref} className="relative inline" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="cursor-help underline decoration-dotted decoration-1 underline-offset-[3px] [font:inherit] [color:inherit]"
      >
        {children}
      </button>
      {open && (
        <span
          ref={note}
          id={id}
          role="note"
          className="absolute bottom-full left-1/2 z-30 mb-2 block w-[min(18rem,80vw)] translate-x-[calc(-50%+var(--shift,0px))] rounded-lg border border-line-strong bg-ink px-3 py-2 text-left font-sans text-caption font-normal normal-case tracking-normal text-concrete shadow-lg"
        >
          {GLOSSARY[k]}
        </span>
      )}
    </span>
  );
}
