"use client";

import { useEffect, useRef, useState } from "react";

/** UI_FIXES_2 A3: popover cu descrierea completă a formatului (închidere: click în afară sau Escape). */
export default function FormatDetails({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="label cursor-pointer whitespace-nowrap text-[var(--primary)] hover:text-[var(--text-highlight)]"
      >
        FORMAT DETAILS
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Format details"
          className="absolute right-0 top-[calc(100%+8px)] z-30 flex w-[420px] flex-col gap-[6px] rounded-[12px] border bg-[var(--bg-elevated)] p-[16px] shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
          style={{ borderColor: "var(--border-strong)" }}
        >
          {lines.map((line) => (
            <p key={line} className="body-small text-[var(--text-secondary)]">
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
