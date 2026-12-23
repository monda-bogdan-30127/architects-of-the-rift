"use client";

// CLEANUP §7 — coloana unei echipe în draft: antetul, identitatea, sloturile (PickRow), avertismentele de needs,
// Team Attributes (DETAILS), LOCKED și meniul SWAP (mutată din page.tsx).

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import TeamLogo from "@/components/ui/TeamLogo";
import { getCustomTeamAccent } from "@/app/data/teamRegistry";
import { CompIdentityIndicator, CompositionWarnings, TeamAttributesPanel } from "@/components/ui/DraftInsights";
import InfoTip from "@/components/ui/InfoTip";
import type { IdentitySummary, TeamAttributes } from "@/app/draft-engine/draftInsights";
import type { DraftStep, Side } from "@/app/draft-engine/draftTypes";
import type { LaneOrder } from "@/app/draft-engine/laneOrder";
import type { Role } from "@/app/types/champion";
import { MINI_SLOT_SIZE } from "./draftStyles";
import { ROLE_ORDER, getChampionById, getSwapLabel } from "./draftPageUtils";
import PickRow from "./PickRow";

export default function SidebarPanel({
  side, team, score, assignments, showSwap, openSwapRole,
  onSwapToggle, onSwapSelect, swapMenuContainerRef,
  lockedChampionIds, roster, currentStep, isUserTurn, alignRight = false, showMasteryWarnings = false,
  identity, attributes, onChampionHover, onChampionHoverEnd, traitPreview = null, enemyAssignments, laneOrder, isUser = false, details = false,
  hard = false,
}: {
  /**
   * GAME_SETUP §3: Hard — fără identitatea compoziției, avertismentele de compoziție și Team Attributes; trait-urile
   * neutre. (Avertismentele de pe card vin deja oprite prin `showMasteryWarnings`.)
   */
  hard?: boolean;
  /** ONBOARDING §4: modul DETAILS. */
  details?: boolean;
  /** ONBOARDING §3: coloana userului poartă ancorele tipului „first-draft”. */
  isUser?: boolean;
  side: Side;
  team: { name: string; abbreviation: string; logo: string; slug?: string };
  score: number;
  assignments: Partial<Record<Role, string>>;
  showSwap: boolean;
  openSwapRole: Role | null;
  onSwapToggle: (role: Role) => void;
  onSwapSelect: (sourceRole: Role, targetRole: Role) => void;
  swapMenuContainerRef?: { current: HTMLDivElement | null } | null;
  lockedChampionIds: string[];
  roster?: Partial<Record<Role, string>>;
  currentStep?: DraftStep | null;
  isUserTurn?: boolean;
  alignRight?: boolean;
  /** DRAFT_THINKING §1.6 — avertisment F / D pe sloturile userului (nu blochează). */
  showMasteryWarnings?: boolean;
  /** FEEDBACK_FIXES §7.1 / §7.2 — identitatea și atributele echipei. */
  identity: IdentitySummary;
  attributes: TeamAttributes;
  onChampionHover: (championId: string, side: Side, element: HTMLElement) => void;
  onChampionHoverEnd: () => void;
  /** PLAYER_TRAITS §1.5 — campionul din hover, pe rolul proiectat: preview-ul culorii trait-urilor. */
  traitPreview?: { role: Role; championId: string } | null;
  /** PLAYER_TRAITS §7.4 — asignările adversarului și ordinea pe lane (culoarea counter / blind). */
  enemyAssignments?: Partial<Record<Role, string>>;
  laneOrder?: LaneOrder;
}) {
  const swapButtonRefs = useRef<Partial<Record<Role, HTMLButtonElement | null>>>({});
  // Poziția e legată de rolul pentru care a fost măsurată: la închidere sau la
  // schimbarea rolului nu se afișează o poziție veche.
  const [measuredSwapMenu, setMeasuredSwapMenu] = useState<{ role: Role; top: number; left?: number; right?: number } | null>(null);
  const swapMenuPosition = measuredSwapMenu && measuredSwapMenu.role === openSwapRole ? measuredSwapMenu : null;

  useEffect(() => {
    if (!openSwapRole) return;
    const update = () => {
      const btn = swapButtonRefs.current[openSwapRole];
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      setMeasuredSwapMenu({
        role: openSwapRole,
        top: rect.top,
        ...(alignRight ? { right: Math.max(window.innerWidth - rect.left + 8, 8) } : { left: rect.right + 8 }),
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [alignRight, openSwapRole]);

  // Which role slot is currently being filled
  const currentPickRole = (() => {
    if (!currentStep || currentStep.action !== "pick" || currentStep.side !== side) return null;
    return ROLE_ORDER.find((role) => !assignments[role]) ?? null;
  })();

  const isActiveTeam = currentStep?.side === side;

  return (
    <aside
      data-coach={isUser ? "draft-team" : undefined}
      className={isActiveTeam ? "draft-active-side" : ""}
      style={{
      width: 240,
      flexShrink: 0,
      display: "flex",
      flexDirection: "column",
      height: "100%",
      background: "var(--bg-surface)",
      borderRight: !alignRight ? "none" : undefined,
      padding: "12px 10px 10px",
      overflow: "hidden",
      transition: "box-shadow 0.4s ease",
    }}>

      {/* Team header */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        flexDirection: alignRight ? "row-reverse" : "row",
        marginBottom: "8px",
        padding: "0 2px",
      }}>
        {team.logo && (
          <TeamLogo team={team} size={26} />
        )}
        <div style={{ flex: 1 }}>
          <div
            className="label"
            style={{
              color: isActiveTeam ? "var(--primary)" : "var(--text-highlight)",
              textAlign: alignRight ? "right" : "left",
              transition: "color 0.2s",
            }}
          >
            {/* GAME_SETUP R1: abrevierea echipei create, subliniată cu culoarea ei. */}
            {getCustomTeamAccent(team) ? (
              <span style={{ borderBottom: `3px solid ${getCustomTeamAccent(team)}`, paddingBottom: 1 }} data-team-accent>{team.abbreviation}</span>
            ) : (
              team.abbreviation
            )}
          </div>
          <div
            className="body-small"
            style={{ color: "var(--text-muted)", textAlign: alignRight ? "right" : "left", fontSize: "12px" }}
          >
            {score} WIN{score !== 1 ? "S" : ""}
          </div>
        </div>
      </div>

      {/* §7.1: tipul de comp, sub header */}
      {!hard && <CompIdentityIndicator summary={identity} alignRight={alignRight} showStrength={details} />}

      {/* Thin accent line */}
      <div style={{
        height: "1px",
        background: isActiveTeam
          ? "linear-gradient(" + (alignRight ? "270deg" : "90deg") + ", var(--primary), transparent)"
          : "var(--divider)",
        marginBottom: "10px",
        transition: "background 0.3s",
      }} />

      {/* Pick rows */}
      <div style={{ display: "flex", flexDirection: "column", gap: "5px", flex: 1, overflow: "hidden" }}>
        {ROLE_ORDER.map((role) => {
          const championId = assignments[role];
          const champion = championId ? getChampionById(championId) : null;
          const isCurrentSlot = currentPickRole === role;
          const isSwapOpen = openSwapRole === role;

          return (
            <PickRow
              key={`${side}-${role}`}
              side={side}
              role={role}
              championId={championId}
              champion={champion}
              isSwapOpen={isSwapOpen}
              alignRight={alignRight}
              showSwap={showSwap}
              swapMenuContainerRef={swapMenuContainerRef}
              swapButtonRef={(node) => { swapButtonRefs.current[role] = node; }}
              onSwapToggle={onSwapToggle}
              onChampionHover={onChampionHover}
              onChampionHoverEnd={onChampionHoverEnd}
              roster={roster}
              traitPreview={traitPreview}
              laneOrder={laneOrder}
              enemyAssignments={enemyAssignments}
              assignments={assignments}
              showMasteryWarnings={showMasteryWarnings}
              showSpiritStatus={isUser}
              showOffers={details}
              neutralTraits={hard}
            />
          );
        })}
      </div>

      {/* ONBOARDING §4: avertismentele de needs mereu; atributele echipei (live, pliabil) doar în DETAILS. */}
      {!hard && <CompositionWarnings attributes={attributes} alignRight={alignRight} />}
      {details && !hard && <TeamAttributesPanel attributes={attributes} alignRight={alignRight} />}

      {/* Locked champions */}
      {lockedChampionIds.length > 0 && (
        <div style={{ marginTop: "10px", borderTop: "1px solid var(--divider)", paddingTop: "8px" }}>
          <div className="label" style={{ color: "var(--text-muted)", fontSize: "9px", marginBottom: "5px", textAlign: alignRight ? "right" : "left" }}>
            LOCKED <InfoTip term="fearless" size={9} />
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "3px", justifyContent: alignRight ? "flex-end" : "flex-start" }}>
            {lockedChampionIds.map((chamId, i) => {
              const cham = chamId ? getChampionById(chamId) : null;
              return (
                <div key={i} style={{
                  width: MINI_SLOT_SIZE,
                  height: MINI_SLOT_SIZE,
                  position: "relative",
                  overflow: "hidden",
                  opacity: 0.45,
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-default)",
                }}>
                  {cham && <Image src={cham.image} alt={cham.name} fill sizes={`${MINI_SLOT_SIZE}px`} style={{ objectFit: "cover" }} />}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Swap portal */}
      {openSwapRole && swapMenuPosition && typeof document !== "undefined" && createPortal(
        <div
          ref={swapMenuContainerRef ?? null}
          style={{
            position: "fixed",
            zIndex: 120,
            top: swapMenuPosition.top,
            left: swapMenuPosition.left,
            right: swapMenuPosition.right,
            width: "152px",
            background: "var(--bg-elevated)",
            border: "1px solid var(--primary)",
            boxShadow: "0 8px 24px rgba(0,0,0,0.55)",
            padding: "6px",
          }}
        >
          {ROLE_ORDER.filter((r) => r !== openSwapRole).map((targetRole) => (
            <button
              key={`${side}-${openSwapRole}-${targetRole}`}
              type="button"
              onClick={() => onSwapSelect(openSwapRole, targetRole)}
              className="button"
              style={{
                width: "100%",
                padding: "8px 10px",
                background: "none",
                border: "none",
                cursor: "pointer",
                textAlign: "left",
                color: "var(--text-secondary)",
                fontFamily: '"Spiegel", sans-serif',
                transition: "color 0.1s, background 0.1s",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = "var(--primary)"; e.currentTarget.style.background = "var(--bg-hover)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = "var(--text-secondary)"; e.currentTarget.style.background = "none"; }}
            >
              {getSwapLabel(targetRole)}
            </button>
          ))}
        </div>,
        document.body
      )}
    </aside>
  );
}
