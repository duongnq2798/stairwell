"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";

export const HOLD_MS = 600;

/**
 * The signature ritual: hold to commit a consequential action.
 * - Pointer: press and hold for HOLD_MS. Releasing early cancels (the slab slackens, the button shakes once).
 * - Keyboard: Enter confirms at once; holding Space works like the pointer.
 * - Assistive tech "click" (event.detail === 0) confirms. A plain mouse click does nothing.
 * A timer decides, never the animation.
 */
export function HoldButton({
  label,
  hint = "Press and hold, or press Enter",
  disabled,
  onConfirm,
}: {
  label: string;
  hint?: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const [shake, setShake] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const hintId = useId();

  useEffect(() => () => clear(), []);

  function clear() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }

  function start() {
    if (disabled || timer.current) return;
    fired.current = false;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      fired.current = true;
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  }

  function cancel() {
    if (!timer.current) return;
    clear();
    setHolding(false);
    if (!fired.current) {
      setShake(true);
      setTimeout(() => setShake(false), 320);
    }
  }

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    start();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!disabled) onConfirm();
    } else if (e.key === " ") {
      e.preventDefault();
      if (!e.repeat) start();
    }
  };
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " ") {
      e.preventDefault();
      cancel();
    }
  };
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    // detail === 0: activated by assistive technology, not a mouse. Confirm.
    if (e.detail === 0 && !disabled) onConfirm();
  };

  return (
    <div className="w-full max-w-[28rem]">
      <button
        type="button"
        disabled={disabled}
        aria-describedby={hintId}
        onPointerDown={onPointerDown}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onClick={onClick}
        onContextMenu={(e) => e.preventDefault()}
        className={`hold-button relative isolate h-14 w-full select-none overflow-hidden rounded-pill bg-accent px-6 text-lead text-accent-ink touch-none disabled:opacity-50 ${
          shake ? "hold-shake" : ""
        }`}
        data-holding={holding || undefined}
      >
        <span aria-hidden="true" className="hold-fill absolute inset-0 -z-10 origin-left bg-ice-top/25" />
        <span className="relative">{label}</span>
      </button>
      <p id={hintId} className="mt-2 text-caption text-muted">
        {hint}
      </p>
    </div>
  );
}
