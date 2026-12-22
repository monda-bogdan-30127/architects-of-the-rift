// CLEANUP §7 — un rând de slot din coloana echipei: SWAP, campionul, rolul, trait-urile, jucătorul și avertismentele
// off-role / F-D (mutat din SidebarPanel, page.tsx).

import Image from "next/image";
import { players } from "@/app/data/players";
import { traitShort } from "@/app/data/glossary";
import { getResourceDemand } from "@/app/draft-engine/championResource";
import { PLAYER_TRAIT_INFO, isActiveTrait } from "@/app/types/playerTraits";
import { getTraitTone } from "@/app/utils/playerTraitUtils";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import type { LaneOrder } from "@/app/draft-engine/laneOrder";
import { teamSetupFor } from "@/app/draft-engine/traitEffects";
import type { Side } from "@/app/draft-engine/draftTypes";
import type { Champion, Role } from "@/app/types/champion";
import { getRoleLabel } from "./draftPageUtils";
import { getTopOffers } from "@/app/draft-engine/draftInsights";
import SpiritStatusBadges from "@/components/ui/SpiritStatusBadges";

const ROLE_ICONS: Record<Role, string> = {
  top: "/pictures/filter-tag.png",
  jungle: "/pictures/filter-tag-1.png",
  mid: "/pictures/filter-tag-2.png",
  adc: "/pictures/filter-tag-3.png",
  support: "/pictures/filter-tag-4.png",
};

export default function PickRow({
  side, role, championId, champion, isSwapOpen, alignRight, showSwap, swapMenuContainerRef, swapButtonRef,
  onSwapToggle, onChampionHover, onChampionHoverEnd, roster, traitPreview, laneOrder, enemyAssignments, assignments,
  showMasteryWarnings, showSpiritStatus = false, showOffers = false, neutralTraits = false,
}: {
  /** GAME_SETUP §3: în Hard, trait-urile nu se colorează după campion (culoarea ar spune dacă pick-ul e bun). */
  neutralTraits?: boolean;
  side: Side;
  role: Role;
  championId: string | undefined;
  champion: Champion | null;
  isSwapOpen: boolean;
  alignRight: boolean;
  showSwap: boolean;
  swapMenuContainerRef?: { current: HTMLDivElement | null } | null;
  swapButtonRef: (node: HTMLButtonElement | null) => void;
  onSwapToggle: (role: Role) => void;
  onChampionHover: (championId: string, side: Side, element: HTMLElement) => void;
  onChampionHoverEnd: () => void;
  roster?: Partial<Record<Role, string>>;
  traitPreview: { role: Role; championId: string } | null;
  laneOrder?: LaneOrder;
  enemyAssignments?: Partial<Record<Role, string>>;
  assignments: Partial<Record<Role, string>>;
  showMasteryWarnings: boolean;
  /** SPIRIT_VOLATILITY §9: Slump / oboseala High lângă numele jucătorilor userului. */
  showSpiritStatus?: boolean;
  /** PLAYTEST_2 C7.2: în modul DETAILS, două chip-uri cu cele mai mari `offers` ale campionului. */
  showOffers?: boolean;
}) {
  return (
    <div
      ref={isSwapOpen ? (swapMenuContainerRef as React.RefObject<HTMLDivElement> | null) ?? null : null}
      style={{
        display: "flex",
        alignItems: "stretch",
        flexDirection: alignRight ? "row-reverse" : "row",
        gap: "5px",
      }}
    >
      {/* Swap button */}
      {showSwap && champion ? (
        <button
          ref={swapButtonRef}
          type="button"
          onClick={() => onSwapToggle(role)}
          style={{
            width: "18px",
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "none",
            border: "none",
            cursor: "pointer",
            opacity: isSwapOpen ? 1 : 0.45,
            transition: "opacity 0.15s",
            padding: 0,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
          onMouseLeave={(e) => (e.currentTarget.style.opacity = isSwapOpen ? "1" : "0.45")}
        >
          <Image src="/svg/swap.svg" alt="swap" width={13} height={13} style={{ objectFit: "contain" }} />
        </button>
      ) : (
        <div style={{ width: "18px", flexShrink: 0 }} />
      )}

      {/* Pick card */}
      <div
        className={`draft-pick-slot ${alignRight ? "draft-pick-slot-right" : ""}`}
        onMouseEnter={champion ? (event) => onChampionHover(champion.id, side, event.currentTarget) : undefined}
        onMouseLeave={champion ? onChampionHoverEnd : undefined}
        style={{
          flex: 1,
          // UI_FIXES_1 §5: cartonașul crește cu trait-urile și avertismentele (înălțimea fixă le tăia).
          minHeight: "64px",
          display: "flex",
          flexDirection: alignRight ? "row-reverse" : "row",
          alignItems: "center",
          gap: "8px",
          background: "var(--bg-elevated)",
          border: `1px solid ${champion ? "var(--border-default)" : "var(--divider)"}`,
          opacity: champion ? 1 : 0.7,
          padding: "5px 8px",
          overflow: "hidden",
        }}
      >
        {/* Square champion image */}
        <div style={{
          width: "52px",
          height: "52px",
          flexShrink: 0,
          position: "relative",
          overflow: "hidden",
          borderRadius: "3px",
          background: "var(--bg-surface)",
          border: "1px solid var(--border-default)",
        }}>
          {champion ? (
            <Image
              src={champion.image || "/pictures/champion-thumbnail-placeholder.png"}
              alt={champion.name}
              fill
              sizes="52px"
              style={{ objectFit: "cover", objectPosition: "50% 15%" }}
            />
          ) : (
            <div style={{
              width: "100%",
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}>
              <Image
                src={ROLE_ICONS[role]}
                alt={getRoleLabel(role)}
                width={18}
                height={18}
                style={{ objectFit: "contain", opacity: 0.2 }}
              />
            </div>
          )}
        </div>

        {/* Role + name text */}
        <div style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: "2px",
          overflow: "hidden",
          textAlign: alignRight ? "right" : "left",
        }}>
          {/* Role label */}
          {/* UI_FIXES_1 §5: rândul se rupe (flexWrap) în loc să taie trait-urile. */}
          <div style={{ display: "flex", alignItems: "center", columnGap: "4px", rowGap: "1px", flexWrap: "wrap", flexDirection: alignRight ? "row-reverse" : "row" }}>
            <Image src={ROLE_ICONS[role]} alt={getRoleLabel(role)} width={10} height={10} style={{ objectFit: "contain", opacity: 0.5, flexShrink: 0 }} />
            <span style={{
              fontSize: "8px",
              fontFamily: '"Spiegel", sans-serif',
              fontWeight: 700,
              letterSpacing: "0.12em",
              color: "var(--text-muted)",
              textTransform: "uppercase",
            }}>
              {getRoleLabel(role)}
            </span>
            {/* PLAYER_TRAITS §3: trait-urile jucătorului, colorate după campionul din slot (sau din hover) */}
            {(() => {
              const player = roster?.[role] ? players.find((entry) => entry.id === roster[role]) : undefined;
              const traits = (player?.traits ?? []).filter(isActiveTrait);
              if (!traits.length) return null;
              const colorChampionId = championId ?? (traitPreview?.role === role ? traitPreview.championId : null);
              const demand = colorChampionId ? getResourceDemand(colorChampionId, role) : null;
              const grade = colorChampionId && player ? getChampionGrade(player, colorChampionId) : null;
              // Ordinea pe lane: rol deja ocupat la ei → din secvența de pick-uri; altfel, dacă au ales deja pe rol.
              const order = laneOrder?.[role] ?? (enemyAssignments?.[role] ? "counter" : "blind");
              // UI_FIXES_1 §5: cel mult 2 trait-uri pe card; restul în „+N”, cu toate în tooltip.
              const describe = (entry: (typeof traits)[number]) =>
                `${PLAYER_TRAIT_INFO[entry.id].label}${entry.intensity === 2 ? " (Strong)" : ""}: ${traitShort(entry.id)}`;
              const shown = traits.length > 2 ? traits.slice(0, 2) : traits;
              const hidden = traits.length - shown.length;
              const chips = shown.map((trait) => {
                const setup = teamSetupFor(Object.values(assignments), colorChampionId);
                const tone = neutralTraits ? "neutral" : getTraitTone(trait.id, { demand, grade, order, setup });
                return (
                  <span
                    key={trait.id}
                    title={describe(trait)}
                    style={{
                      fontSize: "9px",
                      fontFamily: '"Spiegel", sans-serif',
                      fontWeight: 700,
                      letterSpacing: "0.04em",
                      textTransform: "uppercase",
                      whiteSpace: "nowrap",
                      color: tone === "good" ? "var(--success)" : tone === "bad" ? "var(--danger)" : "var(--text-muted)",
                      cursor: "help",
                    }}
                  >
                    · {PLAYER_TRAIT_INFO[trait.id].label}{trait.intensity === 2 ? " ●" : ""}
                  </span>
                );
              });
              if (hidden > 0) {
                chips.push(
                  <span
                    key="more"
                    title={traits.map(describe).join("\n")}
                    style={{ fontSize: "9px", fontFamily: '"Spiegel", sans-serif', fontWeight: 700, whiteSpace: "nowrap", color: "var(--text-muted)", cursor: "help" }}
                  >
                    +{hidden}
                  </span>,
                );
              }
              return chips;
            })()}
          </div>

          {/* Player name */}
          <span style={{
            fontSize: "11px",
            fontFamily: '"Spiegel", sans-serif',
            fontWeight: 700,
            letterSpacing: "0.04em",
            color: champion ? "var(--text-primary)" : roster?.[role] ? "var(--text-secondary)" : "var(--text-muted)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            textTransform: "uppercase",
          }}>
            {roster?.[role] ? (players.find((entry) => entry.id === roster[role])?.name ?? roster[role]) : "—"}
          </span>
          {showSpiritStatus && roster?.[role] ? <SpiritStatusBadges playerId={roster[role]!} compact /> : null}

          {/* Champion name — shown only after pick */}
          {champion && (
            <span style={{
              fontSize: "9px",
              fontFamily: '"Spiegel", sans-serif',
              fontWeight: 500,
              letterSpacing: "0.03em",
              color: "var(--text-muted)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              textTransform: "uppercase",
            }}>
              {champion.name}
            </span>
          )}

          {/* PLAYTEST_2 C7.2: ce aduce campionul echipei („Pick · Burst”), cu bara în care intră ca tooltip. */}
          {showOffers && champion && (
            <div data-offer-chips style={{ display: "flex", gap: "3px", flexWrap: "wrap", flexDirection: alignRight ? "row-reverse" : "row" }}>
              {getTopOffers(champion.id, role).map((offer) => (
                <span
                  key={offer.key}
                  title={offer.group ? `${offer.label}: counts toward ${offer.group}` : offer.label}
                  style={{
                    fontSize: "8px",
                    fontFamily: '"Spiegel", sans-serif',
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                    whiteSpace: "nowrap",
                    color: "var(--text-secondary)",
                    border: "1px solid var(--border-default)",
                    borderRadius: "3px",
                    padding: "0 4px",
                    lineHeight: "13px",
                    cursor: "help",
                  }}
                >
                  {offer.label}
                </span>
              ))}
            </div>
          )}

          {/* DRAFT_PICK_ORDER_SLOTS §3.3: campionul nu joacă rolul slotului — doar avertisment */}
          {showMasteryWarnings && champion && !champion.roles.includes(role) && (() => {
            const text = `${champion.name} doesn't play ${role === "adc" ? "ADC" : role.charAt(0).toUpperCase() + role.slice(1)}`;
            return (
              <span title={text} style={{
                fontSize: "9px",
                fontFamily: '"Spiegel", sans-serif',
                fontWeight: 700,
                letterSpacing: "0.03em",
                lineHeight: 1.2,
                color: "var(--danger)",
                // UI_FIXES_1 §5: pe 2 rânduri, nu tăiat pe unul; textul complet rămâne în title.
                whiteSpace: "normal",
                overflow: "hidden",
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
              }}>
                {text}
              </span>
            );
          })()}

          {/* §1.6: jucătorul nu știe campionul (F / D) — doar avertisment */}
          {showMasteryWarnings && champion && roster?.[role] && (() => {
            const player = players.find((entry) => entry.id === roster[role]);
            const grade = player ? getChampionGrade(player, champion.id) : null;
            if (grade !== "F" && grade !== "D") return null;
            const text = grade === "F"
              ? `${player!.name} doesn't play ${champion.name} (F): no contribution in the simulation`
              : `Grade D: reduced performance`;
            return (
              <span title={text} style={{
                fontSize: "9px",
                fontFamily: '"Spiegel", sans-serif',
                fontWeight: 700,
                letterSpacing: "0.03em",
                lineHeight: 1.2,
                color: grade === "F" ? "var(--danger)" : "var(--warning)",
                // UI_FIXES_1 §5: pe 2 rânduri, nu tăiat pe unul; textul complet rămâne în title.
                whiteSpace: "normal",
                overflow: "hidden",
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
              }}>
                {text}
              </span>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
