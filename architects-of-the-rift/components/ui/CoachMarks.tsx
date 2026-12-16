"use client";

// ONBOARDING §3 — un sfat din primul sezon: balonul lângă elementul `data-coach="<anchor>"`, cu restul ecranului ușor
// întunecat, „Next” / „Got it” și „Skip tips”. Nu blochează nimic (stratul întunecat nu prinde click-urile); dacă
// elementul nu e pe ecran, balonul stă centrat. Apare o singură dată (`rift-onboarding`).

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ONBOARDING_TIPS, getOnboardingTip } from "@/app/data/onboardingTips";
import { getGlossaryEntry, helpHref } from "@/app/data/glossary";
import { ONBOARDING_EVENT, markTipSeen, shouldShowTip, skipAllTips } from "@/app/utils/onboardingStorage";
import { useHelpLinkMode } from "@/components/ui/helpLinksContext";

const WIDTH = 320;
const GAP = 12;
const PAD = 6;

function subscribe(onChange: () => void) {
  window.addEventListener(ONBOARDING_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(ONBOARDING_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

type Rect = { top: number; left: number; width: number; height: number };

// Un singur sfat odată: când ecranele se suprapun (dialogul de premii peste dashboard), câștigă cel de mai târziu
// din ONBOARDING_TIPS (dialogul), iar celălalt așteaptă până se închide acesta.
const requested = new Set<string>();
const requestListeners = new Set<() => void>();
const tipOrder = (id: string) => ONBOARDING_TIPS.findIndex((entry) => entry.id === id);
function setRequested(id: string, on: boolean) {
  if (on === requested.has(id)) return;
  if (on) requested.add(id);
  else requested.delete(id);
  requestListeners.forEach((listener) => listener());
}
function subscribeRequests(onChange: () => void) {
  requestListeners.add(onChange);
  return () => {
    requestListeners.delete(onChange);
  };
}
const shownTip = () => [...requested].sort((a, b) => tipOrder(b) - tipOrder(a))[0] ?? null;

/** `active` = momentul sfatului a venit (de exemplu dialogul e deschis). */
export default function CoachMarks({ tip: tipId, active = true }: { tip: string; active?: boolean }) {
  const tip = getOnboardingTip(tipId);
  // DRAFT_LOCK §3: în pagina seriei, termenii fără link (Help s-ar deschide abia după serie).
  const helpLinkMode = useHelpLinkMode();
  const inSeries = helpLinkMode !== "links";
  const pending = useSyncExternalStore(subscribe, () => shouldShowTip(tipId), () => false);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [balloonHeight, setBalloonHeight] = useState(160);
  const balloonRef = useRef<HTMLDivElement | null>(null);
  const step = tip?.steps[Math.min(stepIndex, tip.steps.length - 1)];
  const wanted = Boolean(tip && step && pending && active);
  useEffect(() => {
    setRequested(tipId, wanted);
    return () => setRequested(tipId, false);
  }, [tipId, wanted]);
  const shown = useSyncExternalStore(subscribeRequests, shownTip, () => null);
  const visible = wanted && shown === tipId;

  // Poziția elementului: la fiecare cadru cât e deschis (scroll, resize, elemente care apar mai târziu).
  useEffect(() => {
    if (!visible || !step) return;
    let frame = 0;
    const measure = () => {
      const node = step.anchor ? document.querySelector(`[data-coach="${step.anchor}"]`) : null;
      const box = node?.getBoundingClientRect();
      const onScreen = box && box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
      const next = onScreen ? { top: box.top, left: box.left, width: box.width, height: box.height } : null;
      setRect((current) =>
        current === next || (current && next && current.top === next.top && current.left === next.left && current.width === next.width && current.height === next.height)
          ? current
          : next,
      );
      frame = window.requestAnimationFrame(measure);
    };
    // Elementul din afara ecranului: adus în vedere o dată, la începutul pasului.
    document.querySelector(`[data-coach="${step.anchor}"]`)?.scrollIntoView({ block: "nearest" });
    measure();
    return () => window.cancelAnimationFrame(frame);
  }, [visible, step]);

  // Înălțimea balonului (alt text la fiecare pas), pentru așezarea deasupra / lângă element.
  useLayoutEffect(() => {
    if (balloonRef.current) setBalloonHeight(balloonRef.current.offsetHeight);
  }, [visible, step, rect]);

  if (!visible || !tip || !step) return null;
  const last = stepIndex >= tip.steps.length - 1;

  // Balonul: sub element, deasupra dacă nu încape, altfel în dreapta / stânga; centrat fără element.
  let style: React.CSSProperties;
  if (rect) {
    const below = rect.top + rect.height + PAD + GAP;
    const above = rect.top - PAD - GAP - balloonHeight;
    const centeredLeft = Math.min(Math.max(12, rect.left + rect.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - 12);
    if (below + balloonHeight <= window.innerHeight - 12) style = { top: below, left: centeredLeft };
    else if (above >= 12) style = { top: above, left: centeredLeft };
    else {
      const right = rect.left + rect.width + PAD + GAP;
      const left = right + WIDTH <= window.innerWidth - 12 ? right : Math.max(12, rect.left - PAD - GAP - WIDTH);
      style = { top: Math.min(Math.max(12, rect.top), window.innerHeight - balloonHeight - 12), left };
    }
  } else {
    style = { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
  }

  const finish = () => {
    markTipSeen(tip.id);
    setStepIndex(0);
  };

  return createPortal(
    <div data-coach-tip={tip.id} data-coach-step={stepIndex}>
      {rect ? (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            zIndex: 400,
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            borderRadius: 10,
            boxShadow: "0 0 0 9999px rgba(5, 6, 10, 0.55)",
            border: "2px solid var(--text-highlight)",
            pointerEvents: "none",
          }}
        />
      ) : (
        <div aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(5, 6, 10, 0.55)", pointerEvents: "none" }} />
      )}
      <div
        ref={balloonRef}
        role="dialog"
        aria-label={step.title}
        style={{
          position: "fixed",
          zIndex: 401,
          width: WIDTH,
          ...style,
          background: "var(--bg-elevated)",
          border: "1px solid var(--text-highlight)",
          borderRadius: 12,
          boxShadow: "0 12px 32px rgba(0,0,0,0.6)",
          padding: "14px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          fontFamily: '"Spiegel", sans-serif',
          textAlign: "left",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>{step.title}</span>
          {tip.steps.length > 1 && (
            <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>
              {stepIndex + 1}/{tip.steps.length}
            </span>
          )}
        </div>
        <p style={{ margin: 0, fontSize: 13, lineHeight: "19px", color: "var(--text-primary)" }}>{step.text}</p>
        {step.terms && step.terms.length > 0 && (
          <p style={{ margin: 0, fontSize: 11, color: "var(--text-secondary)" }}>
            {helpLinkMode === "series" ? "In Help after the series: " : helpLinkMode === "setup" ? "In Help once the season starts: " : "More in Help: "}
            {step.terms.map((term, index) => (
              <span key={term}>
                {index > 0 && ", "}
                {inSeries ? (
                  <span style={{ color: "var(--text-primary)" }}>{getGlossaryEntry(term)?.term ?? term}</span>
                ) : (
                  <Link href={helpHref(term)} target="_blank" style={{ color: "var(--primary)" }}>
                    {getGlossaryEntry(term)?.term ?? term}
                  </Link>
                )}
              </span>
            ))}
          </p>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
          <button
            type="button"
            onClick={skipAllTips}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 12, color: "var(--text-secondary)", textDecoration: "underline" }}
          >
            Skip tips
          </button>
          <button
            type="button"
            onClick={() => (last ? finish() : setStepIndex((index) => index + 1))}
            className="label"
            style={{
              cursor: "pointer",
              padding: "6px 14px",
              borderRadius: 8,
              border: "1px solid var(--text-highlight)",
              background: "color-mix(in srgb, var(--text-highlight) 14%, transparent)",
              color: "var(--text-highlight)",
              fontSize: 12,
            }}
          >
            {last ? "GOT IT" : "NEXT"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
