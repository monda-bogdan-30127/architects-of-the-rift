"use client";

// INTERNATIONALS §5.1 pct. 3–4 — ecranul „Preparing <MSI 2027>”, pe tot ecranul: logo-ul jocului, textul pasului
// („Simulating other leagues: 180 / 194 series”, „Drawing groups…”, „Simulating MSI 2027… 12 / 19 series”) și o bară
// de progres. Nu se închide (fără buton, fără Escape); pagina îl scoate când pasul s-a terminat.

import { createPortal } from "react-dom";
import { useEffect } from "react";

type Props = {
  title: string;
  status: string;
  /** 0–1; null = bară nedeterminată. */
  progress: number | null;
};

export default function PreparingScreen({ title, status, progress }: Props) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
  if (typeof document === "undefined") return null;
  const width = progress === null ? 35 : Math.max(2, Math.min(100, progress * 100));
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-[32px] bg-[var(--bg-main)]"
      role="status"
      aria-live="polite"
      data-preparing-screen
    >
      <style>{`
        @keyframes preparing-indeterminate {
          from { transform: translateX(-100%); }
          to { transform: translateX(300%); }
        }
      `}</style>
      {/* PLAYTEST_2 C6: logo-ul vechi („RIFT'S ARCHITECTS”) e înlocuit de nume, ca text, până la logo-ul nou (CLEANUP §6). */}
      <p className="h2 text-[var(--text-highlight)]" style={{ margin: 0, letterSpacing: "0.04em" }}>
        Architects of the Rift
      </p>
      <h1 className="h1 text-[var(--text-primary)]">{title}</h1>
      <div className="flex w-[420px] flex-col items-center gap-[12px]">
        <div className="h-[6px] w-full overflow-hidden rounded-full" style={{ background: "var(--bg-surface)" }}>
          <div
            className="h-full rounded-full"
            style={{
              width: `${width}%`,
              background: "var(--primary)",
              transition: progress === null ? undefined : "width 0.3s ease",
              animation: progress === null ? "preparing-indeterminate 1.2s ease-in-out infinite" : undefined,
            }}
          />
        </div>
        <p className="body-small text-[var(--text-secondary)]" data-preparing-status>
          {status}
        </p>
      </div>
    </div>,
    document.body,
  );
}
