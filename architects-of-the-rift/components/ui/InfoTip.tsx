"use client";

// ONBOARDING §2 — explicația unui termen la îndemână: un „ⓘ” mic (sau alt declanșator, de exemplu un chip de trait)
// care, la hover sau focus, arată textul scurt din glosar și linkul „More in Help”. Tastatura: Tab îl deschide,
// Escape îl închide. Popover-ul stă într-un portal, deci nu e tăiat de containerele cu overflow. Stilul e cel al
// tooltip-urilor din draft (ChampionHoverCard): fundal elevated, bordură, umbră.
// Nu se pune în interiorul unui <a> (are el însuși un link).
// DRAFT_LOCK §3 + PLAYTEST_2 A2: în pagina seriei și în setup (HelpLinksContext) nu are link; arată și textul lung.

import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getGlossaryEntry, helpHref } from "@/app/data/glossary";
import { useHelpLinkMode } from "@/components/ui/helpLinksContext";

const WIDTH = 260;
/** În pagina seriei, cu textul lung: mai lat, ca să nu iasă prea înalt. */
const WIDTH_IN_SERIES = 320;
const CLOSE_DELAY_MS = 150;

type Props = {
  /** Id-ul din glosar. */
  term: string;
  /** Declanșatorul (implicit „ⓘ”). */
  children?: React.ReactNode;
  /** Mărimea lui „ⓘ”. */
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  /** Click-ul nu ajunge la părinte (de exemplu un antet de tabel care sortează). */
  stopClick?: boolean;
};

export default function InfoTip({ term, children, size = 13, className, style, stopClick = false }: Props) {
  const entry = getGlossaryEntry(term);
  const inSeries = useHelpLinkMode() !== "links";
  const width = inSeries ? WIDTH_IN_SERIES : WIDTH;
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const closeTimer = useRef<number | null>(null);
  const tooltipId = useId();

  const cancelClose = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const show = () => {
    cancelClose();
    setOpen(true);
  };
  const hideSoon = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  };
  useEffect(() => cancelClose, []);

  // Sub declanșator; deasupra dacă nu încape; în ecran pe orizontală.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const anchor = triggerRef.current.getBoundingClientRect();
    const height = popoverRef.current?.offsetHeight ?? 90;
    const below = anchor.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, anchor.top - 6 - height) : below;
    const left = Math.min(Math.max(8, anchor.left + anchor.width / 2 - width / 2), window.innerWidth - width - 8);
    setPosition((current) => (current && current.top === top && current.left === left ? current : { top, left }));
  }, [open, width]);

  const onKeyDown = useCallback((event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
    }
  }, []);

  if (!entry) return <>{children}</>;

  return (
    <>
      <span
        ref={triggerRef}
        role="button"
        tabIndex={0}
        aria-label={children ? undefined : `About ${entry.term}`}
        aria-describedby={open ? tooltipId : undefined}
        aria-expanded={open}
        onMouseEnter={show}
        onMouseLeave={hideSoon}
        onFocus={show}
        onBlur={(event) => {
          if (!popoverRef.current?.contains(event.relatedTarget as Node | null)) hideSoon();
        }}
        onKeyDown={onKeyDown}
        onClick={stopClick ? (event) => event.stopPropagation() : undefined}
        className={className}
        data-info-tip={term}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "help",
          outlineOffset: 2,
          ...(children
            ? {}
            : {
                width: size + 3,
                height: size + 3,
                borderRadius: "50%",
                border: "1px solid currentColor",
                color: "var(--text-secondary)",
                fontSize: size - 3,
                fontWeight: 700,
                fontStyle: "italic",
                fontFamily: "Georgia, serif",
                lineHeight: 1,
                verticalAlign: "middle",
                flexShrink: 0,
              }),
          ...style,
        }}
      >
        {children ?? "i"}
      </span>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            id={tooltipId}
            role="tooltip"
            onMouseEnter={show}
            onMouseLeave={hideSoon}
            onKeyDown={onKeyDown}
            onBlur={(event) => {
              if (!popoverRef.current?.contains(event.relatedTarget as Node | null) && event.relatedTarget !== triggerRef.current) hideSoon();
            }}
            data-info-tip-popover={term}
            style={{
              position: "fixed",
              zIndex: 200,
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
              width,
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-default)",
              borderRadius: 8,
              boxShadow: "0 8px 24px rgba(0,0,0,0.55)",
              padding: "10px 12px",
              display: "flex",
              flexDirection: "column",
              gap: 6,
              textTransform: "none",
              letterSpacing: "normal",
              textAlign: "left",
              whiteSpace: "normal",
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-primary)", fontFamily: '"Spiegel", sans-serif' }}>{entry.term}</span>
            <span style={{ fontSize: 12, lineHeight: "17px", color: "var(--text-secondary)", fontFamily: '"Spiegel", sans-serif', fontWeight: 500 }}>
              {entry.short}
            </span>
            {inSeries ? (
              <span style={{ fontSize: 12, lineHeight: "17px", color: "var(--text-primary)", fontFamily: '"Spiegel", sans-serif', fontWeight: 500 }} data-info-tip-long>
                {entry.long}
              </span>
            ) : (
              <Link
                href={helpHref(term)}
                onClick={() => setOpen(false)}
                style={{ fontSize: 11, fontWeight: 700, color: "var(--primary)", fontFamily: '"Spiegel", sans-serif', alignSelf: "flex-start" }}
              >
                More in Help →
              </Link>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
