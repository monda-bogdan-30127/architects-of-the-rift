// CLEANUP §7 — antetul draftului: ban-urile ambelor echipe, titlul pasului, „Bo · Fearless” și EXIT DRAFT (mutat din page.tsx).

import Image from "next/image";
import InfoTip from "@/components/ui/InfoTip";
import type { DraftStep } from "@/app/draft-engine/draftTypes";
import type { Champion } from "@/app/types/champion";
import { MINI_SLOT_SIZE } from "./draftStyles";
import { getChampionById } from "./draftPageUtils";

export default function DraftHeader({
  bo, currentStep, isUserTurn, previewBans, blueTeam, redTeam, onExit,
}: {
  bo: number;
  currentStep: DraftStep | null;
  isUserTurn: boolean;
  previewBans: { bansBlue: string[]; bansRed: string[] };
  blueTeam: { abbreviation: string };
  redTeam: { abbreviation: string };
  /** DRAFT_LOCK §2.2: „Leave the series?”. */
  onExit: () => void;
}) {
  const activeTeamAbbr = currentStep?.side === "blue" ? blueTeam.abbreviation : redTeam.abbreviation;
  const title = currentStep
    ? `${activeTeamAbbr}'s ${currentStep.action === "ban" ? "Ban" : "Pick"} ${currentStep.label.replace(/[BR]/g, "")}`
    : "Draft Complete";

  return (
    <header style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "10px 16px 8px",
      background: "var(--bg-surface)",
      borderBottom: "1px solid var(--divider)",
      flexShrink: 0,
      gap: "12px",
    }}>
      {/* Blue bans */}
      <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
        {Array.from({ length: 5 }).map((_, i) => {
          const chamId = previewBans.bansBlue[i];
          const cham = chamId ? getChampionById(chamId) : null;
          const isActive = isUserTurn && currentStep?.action === "ban" && currentStep.side === "blue" && i === previewBans.bansBlue.length;
          return <BanSlot key={`bb-${i}`} champion={cham} isActive={isActive} size={MINI_SLOT_SIZE} />;
        })}
      </div>

      {/* Center title */}
      <div style={{ textAlign: "center", flex: 1 }}>
        <h3 className="h3" data-coach="draft-title" style={{ color: "var(--text-primary)", marginBottom: "2px" }}>{title}</h3>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "16px" }}>
          <span className="body-small" style={{ color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: 6 }}>
            Bo{bo} · Fearless <InfoTip term="fearless" size={11} />
          </span>
          {/* DRAFT_LOCK §2.2: ieșirea trece prin „Leave the series?” (seria rămâne salvată). */}
          <button
            type="button"
            onClick={onExit}
            className="button"
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "var(--text-muted)",
              fontFamily: "inherit",
              transition: "color 0.15s",
              padding: "2px 6px",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text-secondary)")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
          >
            EXIT DRAFT
          </button>
        </div>
      </div>

      {/* Red bans */}
      <div style={{ display: "flex", gap: "4px", alignItems: "center", flexDirection: "row-reverse" }}>
        {Array.from({ length: 5 }).map((_, i) => {
          const chamId = previewBans.bansRed[i];
          const cham = chamId ? getChampionById(chamId) : null;
          const isActive = isUserTurn && currentStep?.action === "ban" && currentStep.side === "red" && i === previewBans.bansRed.length;
          return <BanSlot key={`br-${i}`} champion={cham} isActive={isActive} size={MINI_SLOT_SIZE} />;
        })}
      </div>
    </header>
  );
}

// ─── Ban slot ──────────────────────────────────────────────────────────────────
function BanSlot({ champion, isActive, size }: { champion: Champion | null; isActive: boolean; size: number }) {
  return (
    <div
      className={isActive ? "draft-ban-active" : ""}
      style={{
        width: size,
        height: size,
        background: champion ? "transparent" : "var(--bg-elevated)",
        border: champion ? "none" : "1px solid var(--border-default)",
        position: "relative",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {champion && (
        <>
          <Image src={champion.image || "/pictures/champion-thumbnail-placeholder.png"} alt={champion.name} fill sizes={`${size}px`} style={{ objectFit: "cover", filter: "grayscale(0.5) brightness(0.55)" }} />
          <div style={{
            position: "absolute",
            inset: 0,
            background: "rgba(239,68,68,0.35)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <svg width={size * 0.38} height={size * 0.38} viewBox="0 0 14 14" fill="none">
              <line x1="2" y1="2" x2="12" y2="12" stroke="rgba(239,68,68,0.95)" strokeWidth="2" strokeLinecap="round" />
              <line x1="12" y1="2" x2="2" y2="12" stroke="rgba(239,68,68,0.95)" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </div>
        </>
      )}
    </div>
  );
}
