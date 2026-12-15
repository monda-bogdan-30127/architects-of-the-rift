"use client";

// UI_FIXES_1 §2.5 — confirmarea la PLAY: „Enter the series?”, cu echipele, formatul și faza. Avertismentele de Spirit
// (fostul dialog „Be Aware!”) apar în același dialog, sub antet, ca să nu se deschidă două dialoguri la rând.

import { createPortal } from "react-dom";
import type { SeriesBestOf } from "@/app/draft-engine/draftTypes";
import { useEffect } from "react";
import Button from "@/components/ui/Button";
import TeamLogo from "@/components/ui/TeamLogo";
import type { Team } from "@/app/types/team";
import { getSpiritFeelsLabel } from "@/app/draft-engine/playerSpiritStorage";
import type { BeAwareEntry } from "@/components/ui/BeAwareDialog";

type Props = {
  open: boolean;
  leftTeam: Team | null;
  rightTeam: Team | null;
  bestOf: SeriesBestOf;
  /** „Regular Season · Round 4”, „Playoff · Upper Final”. */
  phaseLabel: string;
  beAwareEntries: BeAwareEntry[];
  onEnter: () => void;
  onCancel: () => void;
};

export default function EnterSeriesDialog({ open, leftTeam, rightTeam, bestOf, phaseLabel, beAwareEntries, onEnter, onCancel }: Props) {
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open, onCancel]);

  if (!open || !leftTeam || !rightTeam || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(11,11,15,0.40)] backdrop-blur-[4px] px-[16px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="enter-series-title"
        className="relative flex w-[560px] max-w-[calc(100vw-32px)] flex-col items-center gap-[24px] rounded-[16px] bg-[var(--bg-surface)] px-[40px] py-[40px] text-center shadow-[0_24px_80px_rgba(0,0,0,0.45)]"
      >
        <div className="flex flex-col items-center gap-[8px]">
          <h2 id="enter-series-title" className="h1 text-[var(--text-primary)]">
            Enter the series?
          </h2>
          <p className="body-small text-[var(--text-secondary)]">
            {phaseLabel} · Bo{bestOf}
          </p>
        </div>

        <div className="flex items-center justify-center gap-[24px]">
          <div className="flex items-center gap-[12px]">
            <p className="label text-[var(--text-primary)]">{leftTeam.abbreviation}</p>
            <TeamLogo team={leftTeam} size={48} />
          </div>
          <span className="body-small text-[var(--text-secondary)]">vs</span>
          <div className="flex items-center gap-[12px]">
            <TeamLogo team={rightTeam} size={48} />
            <p className="label text-[var(--text-primary)]">{rightTeam.abbreviation}</p>
          </div>
        </div>

        {beAwareEntries.length > 0 && (
          <div className="flex w-full flex-col gap-[8px] rounded-[12px] border border-[var(--border-default)] px-[20px] py-[16px] text-left">
            <p className="label" style={{ color: "#FFB347" }}>
              Be aware
            </p>
            {beAwareEntries.map((entry) => (
              <p key={entry.playerId} className="body-small text-[var(--text-primary)]">
                <span style={{ fontWeight: 600 }}>{entry.playerName}</span> {getSpiritFeelsLabel(entry.spirit).toLowerCase()} —{" "}
                <span className="text-[var(--text-secondary)]">{entry.recommendation}</span>
              </p>
            ))}
          </div>
        )}

        {/* DRAFT_LOCK §2.3: din seria începută nu se mai iese până la final (doar spre pagina de start). */}
        <p className="body-small text-[var(--text-primary)]" data-series-lock-note>
          Once you enter, you&apos;ll stay in this series until it ends. You can leave to the start page and continue later
          from the same point.
        </p>

        <div className="flex items-center justify-center gap-[24px]">
          <Button variant="secondary" onClick={onCancel}>
            CANCEL
          </Button>
          <Button variant="main" onClick={onEnter}>
            ENTER SERIES
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
