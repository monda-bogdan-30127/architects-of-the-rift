// CLEANUP §7 — grila de campioni a draftului, cu gradele de mastery (mutată din page.tsx).

import Image from "next/image";
import { GRADE_COLORS } from "@/components/ui/DraftInsights";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import type { Champion } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import type { ChampionMasteryGrade } from "@/app/types/championMastery";
import { CHAMPION_CARD_GAP, CHAMPION_CARD_SIZE, CHAMPION_GRID_COLUMNS } from "./draftStyles";

// ─── Champion Grid ─────────────────────────────────────────────────────────────
// ── Mastery grade colours & tooltip descriptions ─────────────────────────────

// GRADE_COLORS: components/ui/DraftInsights.tsx (comun cu popover-ul de click dreapta, §8).

const GRADE_TOOLTIP: Record<ChampionMasteryGrade, string> = {
  SS: "Best in the world — must-ban",
  S:  "Elite level — strong priority",
  A:  "Reliable competitive pick",
  B:  "Decent pick — solid baseline",
  C:  "Below average — narrow situations",
  D:  "Underperforms — avoid unless forced",
  F:  "Cannot play this champion",
};

function MasteryBadgeSmall({ grade }: { grade: ChampionMasteryGrade }) {
  const colors = GRADE_COLORS[grade];
  return (
    <span
      style={{
        position: "absolute",
        top: -3,
        left: -3,
        zIndex: 3,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: grade === "SS" ? 22 : 18,
        height: 18,
        borderRadius: 5,
        background: colors.bg,
        border: `1.5px solid ${colors.border}`,
        color: colors.text,
        fontSize: 8,
        fontWeight: 800,
        letterSpacing: "0.04em",
        fontFamily: '"Spiegel", sans-serif',
        lineHeight: 1,
        pointerEvents: "none",
      }}
    >
      {grade}
    </span>
  );
}

export default function ChampionGrid({
  champions: champs, selectedChampionId, unavailableChampionIds, isUserTurn, onChampionClick, masteryPlayer,
  onChampionHover, onChampionHoverEnd, onChampionContextMenu,
}: {
  champions: Champion[];
  selectedChampionId: string | null;
  unavailableChampionIds: Set<string>;
  isUserTurn: boolean;
  onChampionClick: (id: string) => void;
  masteryPlayer: Player | null;
  onChampionHover: (championId: string, element: HTMLElement) => void;
  onChampionHoverEnd: () => void;
  onChampionContextMenu: (championId: string, event: React.MouseEvent) => void;
}) {
  return (
    <div style={{
      display: "grid",
      gridTemplateColumns: `repeat(${CHAMPION_GRID_COLUMNS}, ${CHAMPION_CARD_SIZE}px)`,
      gap: CHAMPION_CARD_GAP,
    }}>
      {champs.map((champion, idx) => {
        const isUnavailable = unavailableChampionIds.has(champion.id);
        const isSelected = selectedChampionId === champion.id;

        const grade = masteryPlayer ? getChampionGrade(masteryPlayer, champion.id) : null;
        const gradeColors = grade ? GRADE_COLORS[grade] : null;
        const tooltipText = masteryPlayer && grade
          ? `${masteryPlayer.name}: ${grade} — ${GRADE_TOOLTIP[grade]}`
          : undefined;

        // Tooltip alignment based on grid column
        const col = idx % CHAMPION_GRID_COLUMNS;
        const tipAlign = col <= 1 ? "left" : col >= CHAMPION_GRID_COLUMNS - 2 ? "right" : "center";

        return (
          <button
            key={champion.id}
            type="button"
            onClick={() => onChampionClick(champion.id)}
            onMouseEnter={(event) => onChampionHover(champion.id, event.currentTarget)}
            onMouseLeave={onChampionHoverEnd}
            onContextMenu={(event) => onChampionContextMenu(champion.id, event)}
            // aria-disabled, nu disabled: butoanele dezactivate nu primesc evenimente de mouse, iar hover-ul
            // și click-ul dreapta (§7.3 / §8) trebuie să meargă și în afara rândului userului.
            // Click-ul e oricum ignorat în handleChampionClick.
            aria-disabled={!isUserTurn || isUnavailable}
            className="draft-champ-btn"
            {...(tooltipText ? { "data-mastery-tip": tooltipText, "data-tip-align": tipAlign } : {})}
            style={{
              width: CHAMPION_CARD_SIZE,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "3px",
              background: "none",
              border: "none",
              padding: 0,
              filter: isUnavailable ? "grayscale(1)" : "none",
              opacity: isUnavailable ? 0.3 : 1,
            }}
          >
            <div style={{
              width: CHAMPION_CARD_SIZE,
              height: CHAMPION_CARD_SIZE,
              position: "relative",
              overflow: "visible",
              background: "var(--bg-elevated)",
              outline: isSelected
                ? "2px solid var(--primary)"
                : grade && gradeColors
                  ? `2px solid ${gradeColors.border}`
                  : "1px solid var(--border-default)",
              outlineOffset: isSelected ? "-1px" : "0px",
              boxShadow: isSelected ? "0 0 12px rgba(16,228,249,0.3)" : "none",
              transition: "outline 0.12s, box-shadow 0.12s",
              borderRadius: 2,
            }}>
              {grade && !isUnavailable && <MasteryBadgeSmall grade={grade} />}
              <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
                <Image
                  src={champion.image || "/pictures/champion-thumbnail-placeholder.png"}
                  alt={champion.name}
                  fill
                  sizes={`${CHAMPION_CARD_SIZE}px`}
                  className="draft-champ-img"
                  style={{ objectFit: "cover" }}
                />
              </div>
              {isSelected && (
                <div style={{
                  position: "absolute",
                  inset: 0,
                  background: "rgba(16,228,249,0.1)",
                  pointerEvents: "none",
                }} />
              )}
            </div>
            <div
              className="tooltip"
              style={{
                width: CHAMPION_CARD_SIZE,
                textAlign: "center",
                color: isSelected ? "var(--primary)" : "var(--text-secondary)",
                fontSize: "9px",
                letterSpacing: "0.06em",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                padding: "0 2px",
                transition: "color 0.12s",
                fontFamily: '"Spiegel", sans-serif',
                textTransform: "uppercase",
                fontWeight: isSelected ? 600 : 400,
              }}
            >
              {champion.name}
            </div>
          </button>
        );
      })}
    </div>
  );
}
