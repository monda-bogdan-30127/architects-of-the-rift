"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useIsClient } from "@/app/hooks/useClientStorage";
import { createPortal } from "react-dom";
import type { Player } from "@/app/types/player";
import { PLAYER_TRAIT_INFO } from "@/app/types/playerTraits";
import { getDefiningTraits } from "@/components/ui/PlayerTraitList";
import { COMMS_TOOLTIP, getCommsInfo } from "@/app/utils/playerTraitUtils";

type Props = {
  player: Player;
  anchorRef: React.RefObject<HTMLElement | null>;
  visible: boolean;
};

type TooltipPosition = {
  top: number;
  left: number;
};

const GAP = 16;
const VIEWPORT_MARGIN = 16;
const TOOLTIP_WIDTH = 486;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

export default function PlayerCardTooltip({ player, anchorRef, visible }: Props) {
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const mounted = useIsClient();
  const [position, setPosition] = useState<TooltipPosition>({ top: 0, left: 0 });

  const { seed } = player.advancedProfile;
  // PLAYTEST_1_FIXES §8: trait-urile care definesc jucătorul (active, maxim 3, după intensitate), în locul stilului vechi.
  const traits = getDefiningTraits(player);
  const comms = getCommsInfo(player);


  useLayoutEffect(() => {
    if (!visible || !anchorRef.current || !tooltipRef.current) return;

    const updatePosition = () => {
      const anchorRect  = anchorRef.current?.getBoundingClientRect();
      const tooltipRect = tooltipRef.current?.getBoundingClientRect();
      if (!anchorRect || !tooltipRect) return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;

      const rightLeft = anchorRect.right + GAP;
      const leftLeft  = anchorRect.left - tooltipRect.width - GAP;

      let left = rightLeft;
      let top  = anchorRect.top + (anchorRect.height - tooltipRect.height) / 2;

      if (rightLeft + tooltipRect.width + VIEWPORT_MARGIN <= vw) {
        left = rightLeft;
      } else if (leftLeft >= VIEWPORT_MARGIN) {
        left = leftLeft;
      } else {
        left = clamp(
          anchorRect.left + (anchorRect.width - tooltipRect.width) / 2,
          VIEWPORT_MARGIN,
          vw - tooltipRect.width - VIEWPORT_MARGIN,
        );
        const bottomTop = anchorRect.bottom + GAP;
        const topTop    = anchorRect.top - tooltipRect.height - GAP;
        top = bottomTop + tooltipRect.height + VIEWPORT_MARGIN <= vh
          ? bottomTop
          : topTop >= VIEWPORT_MARGIN
            ? topTop
            : top;
      }

      top  = clamp(top,  VIEWPORT_MARGIN, vh - tooltipRect.height - VIEWPORT_MARGIN);
      left = clamp(left, VIEWPORT_MARGIN, vw - tooltipRect.width  - VIEWPORT_MARGIN);
      setPosition({ top, left });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef, visible]);

  if (!mounted || !visible) return null;

  return createPortal(
    <div
      ref={tooltipRef}
      style={{
        position: "fixed",
        top: position.top,
        left: position.left,
        width: TOOLTIP_WIDTH,
        zIndex: 9999,
        borderRadius: 16,
        background: "var(--bg-elevated, #1a1a2e)",
        border: "1px solid rgba(255,255,255,0.08)",
        boxShadow: "-8px 8px 8px 0 rgba(0,0,0,0.45)",
        padding: 16,
        display: "flex",
        flexDirection: "column",
        gap: 12,
        pointerEvents: "none",
      }}
    >
      {/* Header — player name */}
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", color: "var(--text-secondary, rgba(255,255,255,0.5))", textTransform: "uppercase" }}>
        {player.name.toUpperCase()}
      </div>

      {/* Top 3-column row */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>

        {/* Seed */}
        <div style={colStyle}>
          <SectionLabel>Seed</SectionLabel>
          <SeedRow label="Execution"  value={seed.execution}  />
          <SeedRow label="Map Sens"   value={seed.mapSense}    />
          <SeedRow label="Combat"     value={seed.combat}      />
          <SeedRow label="Resilience" value={seed.resilience}  />
          <SeedRow label="Stability"  value={seed.stability}   />
          <SeedRow label="Game Read"  value={seed.gameRead}    />
        </div>

      </div>

      {/* Traits row (PLAYTEST_1_FIXES §8: și fără trait-uri, cu „No defining traits”) */}
      {(
        <div style={colStyle}>
          <SectionLabel>Traits</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {traits.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No defining traits</div>
            ) : null}
            {traits.map((trait) => (
              <div key={trait.id} style={{ fontSize: 12, lineHeight: 1.5, color: "var(--text-primary, rgba(255,255,255,0.9))" }}>
                <span style={{ color: "var(--text-highlight, #e2b96a)", fontWeight: 600 }}>{PLAYER_TRAIT_INFO[trait.id].label}</span>
                {trait.intensity === 2 ? (
                  <span style={{ color: "var(--text-highlight, #e2b96a)", fontSize: 10, fontWeight: 700, marginLeft: 6 }}>STRONG</span>
                ) : null}
                <span style={{ color: "var(--text-secondary, rgba(255,255,255,0.55))" }}> · {PLAYER_TRAIT_INFO[trait.id].description}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PLAYER_TRAITS §3.1: comunicarea */}
      <div style={colStyle}>
        <SectionLabel>Comms</SectionLabel>
        <div style={{ fontSize: 12, lineHeight: 1.5, color: "var(--text-primary, rgba(255,255,255,0.9))" }}>
          <span style={{ color: "var(--text-highlight, #e2b96a)", fontWeight: 600 }}>{comms.level}</span>
          <span style={{ color: "var(--text-secondary, rgba(255,255,255,0.55))" }}> · {COMMS_TOOLTIP}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const colStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.04)",
  borderRadius: 10,
  padding: "10px 12px",
  display: "flex",
  flexDirection: "column",
  gap: 6,
};

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: "0.10em",
      textTransform: "uppercase",
      color: "var(--text-secondary, rgba(255,255,255,0.4))",
      marginBottom: 2,
    }}>
      {children}
    </div>
  );
}

function SeedRow({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 4 }}>
      <span style={{ fontSize: 12, color: "var(--text-secondary, rgba(255,255,255,0.55))" }}>{label}</span>
      <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-primary, rgba(255,255,255,0.9))", fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

