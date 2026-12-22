"use client";

// FEEDBACK_FIXES §7 — UI-ul de draft: tipul de comp, atributele echipei (live) și hover-ul pe campion.

import InfoTip from "@/components/ui/InfoTip";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { players } from "@/app/data/players";
import type { Champion, ChampionNeed, MatchupRelation, Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import { getRoleMatchups } from "@/app/draft-engine/championMatchups";
import { describeMatchupDetailed, type MatchupKind } from "@/app/draft-engine/matchupGrades";
import { getResourceDemand } from "@/app/draft-engine/championResource";
import type { ChampionMasteryGrade } from "@/app/types/championMastery";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import { getPlayerChampionHistoryLine, readPlayerHistoryStore } from "@/app/draft-engine/playerHistoryStorage";
import type { PlayerHistoryStore } from "@/app/draft-engine/playerHistoryTypes";
import { readTeamSeasonStore } from "@/app/draft-engine/teamSeasonStorage";
import { COMP_ATTRIBUTE_INFO, type CompAttribute } from "@/app/types/compAttributes";
import { getAttributeGroupLabel, type ChampionMatchupLine, type IdentitySummary, type TeamAttributes, type TeamAttribute } from "@/app/draft-engine/draftInsights";
import { getNeeds, getOffers, getWeaknesses } from "@/app/draft-engine/championRoleAttributes";

const FONT = '"Spiegel", sans-serif';

function Bar({ value, max = 10, color = "var(--primary)", alignRight = false }: { value: number; max?: number; color?: string; alignRight?: boolean }) {
  const width = `${Math.max(0, Math.min(100, (value / max) * 100))}%`;
  return (
    <div style={{ flex: 1, height: 4, background: "var(--border-default)", borderRadius: 2, overflow: "hidden", display: "flex", justifyContent: alignRight ? "flex-end" : "flex-start" }}>
      <div style={{ width, height: "100%", background: color, borderRadius: 2, transition: "width 0.2s" }} />
    </div>
  );
}

// ─── 7.1 Indicatorul de comp type ────────────────────────────────────────────
/** ONBOARDING §4: bara de claritate doar în modul DETAILS (`showStrength`); eticheta rămâne mereu. */
export function CompIdentityIndicator({ summary, alignRight = false, showStrength = true }: { summary: IdentitySummary; alignRight?: boolean; showStrength?: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3, marginBottom: 8, padding: "0 2px", alignItems: alignRight ? "flex-end" : "flex-start" }}>
      <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexDirection: alignRight ? "row-reverse" : "row" }}>
        <span style={{ fontSize: 10, fontFamily: FONT, fontWeight: 700, letterSpacing: "0.06em", color: summary.split ? "var(--warning)" : "var(--text-primary)", textTransform: "uppercase" }}>
          {summary.split ?? summary.label}
        </span>
        {/* ONBOARDING §2 */}
        <InfoTip term="comp-identity" size={10} />
        {summary.companion && (
          <span style={{ fontSize: 10, fontFamily: FONT, color: "var(--text-secondary)" }}>{summary.companion}</span>
        )}
      </div>
      {showStrength && (
        <div style={{ width: "100%", display: "flex" }}>
          <Bar value={summary.strength} max={1} color={summary.split ? "var(--warning)" : "var(--primary)"} alignRight={alignRight} />
        </div>
      )}
    </div>
  );
}

// ─── 7.2 Atributele echipei (live, pliabil) ───────────────────────────────────
/** PLAYTEST_2 C7: hover pe o bară — atributele grupei, cu suma fiecăruia și campionii care îl aduc. */
function GroupBreakdown({ attribute, anchor }: { attribute: TeamAttribute; anchor: DOMRect }) {
  const width = 230;
  const left = anchor.right + 8 + width <= window.innerWidth - 8 ? anchor.right + 8 : Math.max(8, anchor.left - width - 8);
  return createPortal(
    <div
      role="tooltip"
      data-attribute-breakdown={attribute.key}
      style={{
        position: "fixed", zIndex: 130, top: Math.max(8, Math.min(anchor.top - 8, window.innerHeight - 260)), left, width,
        background: "var(--bg-elevated)", border: "1px solid var(--border-default)", boxShadow: "0 8px 24px rgba(0,0,0,0.55)",
        padding: "8px 10px", display: "flex", flexDirection: "column", gap: 4, pointerEvents: "none",
      }}
    >
      <span style={{ fontSize: 8, fontFamily: FONT, fontWeight: 700, letterSpacing: "0.12em", color: "var(--text-muted)" }}>{attribute.label.toUpperCase()}</span>
      {attribute.parts.map((part) => (
        <div key={part.key} style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span style={{ ...textStyle, color: part.value > 0 ? "var(--text-primary)" : "var(--text-muted)" }}>{part.label}</span>
            <span style={{ ...textStyle, color: part.value > 0 ? "var(--text-primary)" : "var(--text-muted)" }}>{part.value}</span>
          </div>
          {part.champions.length > 0 && (
            <span style={{ fontSize: 9, fontFamily: FONT, color: "var(--text-muted)", lineHeight: 1.3 }}>
              {part.champions.map((entry) => `${entry.name} ${entry.strength}`).join(" · ")}
            </span>
          )}
        </div>
      ))}
    </div>,
    document.body
  );
}

function AttributeRow({ attribute, delta, alignRight }: { attribute: TeamAttribute; delta?: number; alignRight: boolean }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  return (
    <div
      data-attribute-bar={attribute.key}
      onMouseEnter={(event) => setAnchor(event.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setAnchor(null)}
      style={{ display: "flex", alignItems: "center", gap: 6, flexDirection: alignRight ? "row-reverse" : "row", cursor: "help" }}
    >
      <span style={{ width: 62, flexShrink: 0, fontSize: 9, fontFamily: FONT, color: "var(--text-secondary)", textAlign: alignRight ? "right" : "left" }}>{attribute.label}</span>
      <Bar value={attribute.value} alignRight={alignRight} />
      <span style={{ width: 26, flexShrink: 0, fontSize: 9, fontFamily: FONT, textAlign: "right", color: delta ? (delta > 0 ? "var(--success)" : "var(--danger)") : "var(--text-muted)" }}>
        {delta ? `${delta > 0 ? "+" : ""}${delta.toFixed(0)}` : attribute.value.toFixed(0)}
      </span>
      {anchor && <GroupBreakdown attribute={attribute} anchor={anchor} />}
    </div>
  );
}

function DamageSplit({ ad, ap, alignRight = false }: { ad: number; ap: number; alignRight?: boolean }) {
  const total = ad + ap;
  const adShare = total > 0 ? (ad / total) * 100 : 50;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexDirection: alignRight ? "row-reverse" : "row" }} title={`AD ${ad} · AP ${ap}`}>
      <span style={{ width: 62, flexShrink: 0, fontSize: 9, fontFamily: FONT, color: "var(--text-secondary)", textAlign: alignRight ? "right" : "left" }}>AD / AP</span>
      <div style={{ flex: 1, height: 4, display: "flex", borderRadius: 2, overflow: "hidden", background: "var(--border-default)" }}>
        {total > 0 && (
          <>
            <div style={{ width: `${adShare}%`, background: "#E8894A" }} />
            <div style={{ width: `${100 - adShare}%`, background: "#7A8CFF" }} />
          </>
        )}
      </div>
      <span style={{ width: 26, flexShrink: 0, fontSize: 9, fontFamily: FONT, textAlign: "right", color: "var(--text-muted)" }}>
        {total > 0 ? `${Math.round(adShare)}%` : "—"}
      </span>
    </div>
  );
}

/**
 * ONBOARDING §4: avertismentele de needs (No frontline, Low damage…), mereu vizibile, în afara panoului de atribute
 * (care apare doar în modul DETAILS).
 */
export function CompositionWarnings({ attributes, alignRight = false }: { attributes: TeamAttributes; alignRight?: boolean }) {
  if (attributes.warnings.length === 0) return null;
  return (
    <div data-composition-warnings style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, marginTop: 8, justifyContent: alignRight ? "flex-end" : "flex-start" }}>
      <InfoTip term="needs" size={10} />
      {attributes.warnings.map((warning) => (
        <span
          key={warning.id}
          title={warning.reason}
          style={{ fontSize: 9, fontFamily: FONT, color: "var(--warning)", border: "1px solid var(--warning)", borderRadius: 4, padding: "1px 5px", cursor: "help" }}
        >
          {warning.label}
        </span>
      ))}
    </div>
  );
}

export function TeamAttributesPanel({ attributes, alignRight = false }: { attributes: TeamAttributes; alignRight?: boolean }) {
  const [open, setOpen] = useState(true);
  return (
    <div style={{ marginTop: 10, borderTop: "1px solid var(--divider)", paddingTop: 6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4, flexDirection: alignRight ? "row-reverse" : "row", marginBottom: open ? 5 : 0 }}>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="label"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: alignRight ? "right" : "left", color: "var(--text-muted)", fontSize: 9 }}
          aria-expanded={open}
        >
          TEAM ATTRIBUTES {open ? "▾" : "▸"}
        </button>
        <InfoTip term="team-attributes" size={10} />
      </div>
      {open && (
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {attributes.attributes.map((attribute) => (
            <AttributeRow key={attribute.key} attribute={attribute} alignRight={alignRight} />
          ))}
          <DamageSplit ad={attributes.ad} ap={attributes.ap} alignRight={alignRight} />
        </div>
      )}
    </div>
  );
}

// ─── 7.3 Hover pe campion ─────────────────────────────────────────────────────
export type HoverPreview = {
  attributes: (TeamAttribute & { delta: number })[];
  identity: IdentitySummary;
};

function Pips({ value }: { value: number }) {
  return (
    <span style={{ display: "inline-flex", gap: 2 }}>
      {[1, 2, 3, 4, 5].map((index) => (
        <span key={index} style={{ width: 5, height: 5, borderRadius: 1, background: index <= value ? "var(--primary)" : "var(--border-default)" }} />
      ))}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span style={{ fontSize: 8, fontFamily: FONT, fontWeight: 700, letterSpacing: "0.12em", color: "var(--text-muted)" }}>{title}</span>
      {children}
    </div>
  );
}

const textStyle = { fontSize: 10, fontFamily: FONT, color: "var(--text-secondary)", lineHeight: 1.3 } as const;

/** PLAYTEST_2 C7.3: OFFERS cu aceleași etichete ca în hover-ul barelor, plus grupa (bara) în care intră. */
function OfferLabel({ type }: { type: CompAttribute }) {
  const group = getAttributeGroupLabel(type);
  return (
    <span style={textStyle}>
      {COMP_ATTRIBUTE_INFO[type]?.label ?? type}
      {group && <span style={{ color: "var(--text-muted)" }}> · {group}</span>}
    </span>
  );
}

const NEED_PRIORITY_LABEL: Record<ChampionNeed["priority"], string> = { 3: "High", 2: "Medium", 1: "Low" };
const NEED_PRIORITY_COLOR: Record<ChampionNeed["priority"], string> = { 3: "var(--danger)", 2: "var(--warning)", 1: "var(--text-muted)" };

function sortedNeeds(needs: ChampionNeed[] | undefined): ChampionNeed[] {
  return [...(needs ?? [])].sort((a, b) => b.priority - a.priority);
}

/** Needs-urile, cu prioritatea (High / Medium / Low) lângă fiecare. */
function NeedList({ needs }: { needs: ChampionNeed[] }) {
  return (
    <>
      {needs.map((need) => (
        <div key={need.type} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span style={textStyle}>{COMP_ATTRIBUTE_INFO[need.type]?.needLabel ?? need.type}</span>
          <span style={{ ...textStyle, fontSize: 9, fontWeight: 700, color: NEED_PRIORITY_COLOR[need.priority] }}>{NEED_PRIORITY_LABEL[need.priority]}</span>
        </div>
      ))}
    </>
  );
}

/** Bara de jos (LOCK IN / DRAFT READY): tooltip-ul nu coboară peste ea. */
const ACTION_BAR_SPACE = 76;

export function ChampionHoverCard({
  champion, anchor, preview, matchups, details = true, hard = false,
}: {
  /** ONBOARDING §4: NEEDS și WEAK INTO doar în modul DETAILS. */
  details?: boolean;
  /** GAME_SETUP §3: Hard — doar numele și rolurile (restul nu se randează deloc). */
  hard?: boolean;
  champion: Champion;
  anchor: DOMRect;
  preview: HoverPreview | null;
  matchups: ChampionMatchupLine[];
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const width = 250;
  const left = anchor.right + 8 + width <= window.innerWidth - 8 ? anchor.right + 8 : Math.max(8, anchor.left - width - 8);

  // După măsurare: urcă tooltip-ul cât să nu acopere bara cu LOCK IN (poziția direct pe nod, fără re-render).
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const maxTop = window.innerHeight - ACTION_BAR_SPACE - node.offsetHeight;
    node.style.top = `${Math.max(8, Math.min(anchor.top, maxTop))}px`;
  }, [anchor, preview, matchups, details, hard]);

  const offers = [...(champion.offers ?? [])].sort((a, b) => b.strength - a.strength).slice(0, 4);
  // ROSTER_IMPORTS_AND_INFO §3.3: toate needs-urile (71 de campioni au doar prioritate 1), cu prioritatea marcată.
  const needs = sortedNeeds(champion.needs);
  const weaknesses = [...(champion.weaknesses ?? [])].sort((a, b) => b.severity - a.severity).slice(0, 3);

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      style={{
        position: "fixed", zIndex: 130, top: anchor.top, left, width,
        background: "var(--bg-elevated)", border: "1px solid var(--border-default)", boxShadow: "0 8px 24px rgba(0,0,0,0.55)",
        padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8, pointerEvents: "none",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <span style={{ fontSize: 12, fontFamily: FONT, fontWeight: 700, color: "var(--text-primary)", textTransform: "uppercase" }}>{champion.name}</span>
        <span style={{ ...textStyle, color: "var(--text-muted)" }}>
          {champion.roles.join(" / ")}{hard ? "" : ` · ${(champion.damageProfile ?? []).join(" + ")}`}
        </span>
      </div>
      {!hard && offers.length > 0 && (
        <Section title="OFFERS">
          {offers.map((offer) => (
            <div key={offer.type} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <OfferLabel type={offer.type} />
              <Pips value={offer.strength} />
            </div>
          ))}
        </Section>
      )}
      {!hard && details && needs.length > 0 && (
        <Section title="NEEDS">
          <NeedList needs={needs} />
        </Section>
      )}
      {!hard && details && weaknesses.length > 0 && (
        <Section title="WEAK INTO">
          <span style={textStyle}>{weaknesses.map((weakness) => COMP_ATTRIBUTE_INFO[weakness.exposedTo]?.label ?? weakness.exposedTo).join(", ")}</span>
        </Section>
      )}
      {!hard && preview && (
        <Section title="IF PICKED">
          <span style={{ ...textStyle, color: preview.identity.split ? "var(--warning)" : "var(--text-primary)" }}>
            {preview.identity.split ?? preview.identity.label}{preview.identity.companion ? ` ${preview.identity.companion}` : ""}
          </span>
          {preview.attributes.filter((attribute) => attribute.delta !== 0).map((attribute) => (
            <div key={attribute.key} style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={textStyle}>{attribute.label}</span>
              <span style={{ ...textStyle, color: attribute.delta > 0 ? "var(--success)" : "var(--danger)" }}>
                {attribute.delta > 0 ? "+" : ""}{attribute.delta.toFixed(0)} → {attribute.value.toFixed(0)}
              </span>
            </div>
          ))}
        </Section>
      )}
      {!hard && matchups.length > 0 && (
        <Section title="VS THEIR PICKS">
          {matchups.slice(0, 4).map((line) => (
            <div key={line.label} style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ ...textStyle, color: line.kind === "good" ? "var(--success)" : "var(--danger)" }}>{line.label}</span>
              <span style={{ fontSize: 9, fontFamily: FONT, color: "var(--text-muted)", lineHeight: 1.3 }}>{line.reason}</span>
            </div>
          ))}
        </Section>
      )}
    </div>,
    document.body
  );
}

// ─── FEEDBACK_FIXES §8: click dreapta pe campion — grad + winrate ─────────────
export const GRADE_COLORS: Record<ChampionMasteryGrade, { bg: string; text: string; border: string }> = {
  SS: { bg: "#B8860B", text: "#FFF8E1", border: "#FFD466" },
  S: { bg: "#8B1A2B", text: "#FFD1DA", border: "#E84868" },
  A: { bg: "#5B2D8E", text: "#E8D4FF", border: "#A86EDB" },
  B: { bg: "#1A6B5A", text: "#D4F5ED", border: "#38BFA0" },
  C: { bg: "#4A4A52", text: "#D0D0D4", border: "#808088" },
  D: { bg: "#6B4226", text: "#EADDD4", border: "#A87850" },
  F: { bg: "#3A1A1A", text: "#D08080", border: "#802020" },
};

export type ContextMenuTeam = { name: string; abbreviation: string; slug: string; roster: Partial<Record<Role, string>> };

const playersById = new Map(players.map((player) => [player.id, player]));

function record(wins: number, games: number) {
  return games > 0 ? `${wins}–${games - wins} (${Math.round((wins / games) * 100)}%)` : "—";
}

function TeamRows({ champion, team, historyStore }: { champion: Champion; team: ContextMenuTeam; historyStore: PlayerHistoryStore }) {
  const rows = champion.roles.flatMap((role) => {
    const player = team.roster[role] ? playersById.get(team.roster[role]!) : undefined;
    return player ? [{ role, player }] : [];
  });
  const teamLine = readTeamSeasonStore()[team.slug]?.champions[champion.id];
  return (
    <Section title={team.abbreviation}>
      {rows.length === 0 && <span style={textStyle}>No player on its roles</span>}
      {rows.map(({ role, player }) => {
        const grade = getChampionGrade(player, champion.id);
        const colors = GRADE_COLORS[grade];
        const line = getPlayerChampionHistoryLine(historyStore, player.id, champion.id);
        return (
          <div key={`${team.slug}:${role}`} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ ...textStyle, flex: 1, color: "var(--text-primary)" }}>
              {player.name} <span style={{ color: "var(--text-muted)" }}>({role})</span>
            </span>
            <span style={{ minWidth: 22, textAlign: "center", fontSize: 9, fontWeight: 800, fontFamily: FONT, borderRadius: 4, padding: "1px 4px", background: colors.bg, color: colors.text, border: `1px solid ${colors.border}` }}>
              {grade}
            </span>
            <span style={{ ...textStyle, width: 70, textAlign: "right" }}>{record(line.wins, line.games)}</span>
          </div>
        );
      })}
      <span style={{ ...textStyle, color: "var(--text-muted)" }}>Team this season: {teamLine ? record(teamLine.wins, teamLine.games) : "—"}</span>
    </Section>
  );
}

export function ChampionContextMenu({
  champion, position, ours, theirs, matchups, onClose, hard = false,
}: {
  /** GAME_SETUP §3: Hard — doar mastery-ul jucătorilor tăi (fără adversari și matchup-uri). */
  hard?: boolean;
  champion: Champion;
  position: { x: number; y: number };
  ours: ContextMenuTeam;
  theirs: ContextMenuTeam;
  matchups: ChampionMatchupLine[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const width = 280;
  // Store-ul de istoric se citește o dată la deschidere (localStorage).
  const [historyStore] = useState(() => readPlayerHistoryStore());

  // Se închide la click în afara lui și la Escape (alt click dreapta îl înlocuiește, din pagină).
  useEffect(() => {
    const handlePointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", handlePointer);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handlePointer);
      window.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const left = Math.max(8, Math.min(position.x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(position.y, window.innerHeight - node.offsetHeight - 8));
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
  }, [position]);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={`${champion.name}: grades and win rates`}
      onContextMenu={(event) => event.preventDefault()}
      style={{
        position: "fixed", zIndex: 140, top: position.y, left: position.x, width,
        background: "var(--bg-elevated)", border: "1px solid var(--primary)", boxShadow: "0 8px 24px rgba(0,0,0,0.55)",
        padding: "10px 12px", display: "flex", flexDirection: "column", gap: 9,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 12, fontFamily: FONT, fontWeight: 700, color: "var(--text-primary)", textTransform: "uppercase" }}>{champion.name}</span>
        <span style={{ ...textStyle, color: "var(--text-muted)" }}>Grade · season W–L</span>
      </div>
      <TeamRows champion={champion} team={ours} historyStore={historyStore} />
      {!hard && <TeamRows champion={champion} team={theirs} historyStore={historyStore} />}
      {!hard && matchups.length > 0 && (
        <Section title={`VS ${theirs.abbreviation} PICKS`}>
          {matchups.slice(0, 4).map((line) => (
            <div key={line.label} style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ ...textStyle, color: line.kind === "good" ? "var(--success)" : "var(--danger)" }}>{line.label}</span>
              <span style={{ fontSize: 9, fontFamily: FONT, color: "var(--text-muted)", lineHeight: 1.3 }}>{line.reason}</span>
            </div>
          ))}
        </Section>
      )}
    </div>,
    document.body
  );
}

// ─── ROSTER_IMPORTS_AND_INFO §3: click dreapta pe un campion în tab-ul Mastery (ecranul de roster) ─────────
const RESOURCE_DEMAND_LABEL: Record<number, string> = { 5: "Very high", 4: "High", 3: "Neutral", 2: "Low", 1: "Minimal" };
const MATCHUP_PREVIEW = 6;

function MatchupList({ relations, kind, role }: { relations: readonly MatchupRelation[]; kind: MatchupKind; role: Role }) {
  const [expanded, setExpanded] = useState(false);
  const sorted = [...relations].sort((a, b) => b.level - a.level || a.championId.localeCompare(b.championId));
  const visible = expanded ? sorted : sorted.slice(0, MATCHUP_PREVIEW);
  if (sorted.length === 0) return <span style={{ ...textStyle, color: "var(--text-muted)" }}>None listed</span>;
  return (
    <>
      {visible.map((relation) => {
        // Eticheta conține deja numele adversarului („Counter in lane vs Jayce”); rolul lui doar dacă e altul.
        const line = describeMatchupDetailed(relation, kind, role);
        return (
          <div key={`${relation.championId}:${relation.vsRole ?? ""}:${relation.phase}`} style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ ...textStyle, color: kind === "good" ? "var(--success)" : "var(--danger)" }}>
              {line.label}{relation.vsRole ? <span style={{ color: "var(--text-muted)" }}> ({relation.vsRole})</span> : null}
            </span>
            <span style={{ fontSize: 9, fontFamily: FONT, color: "var(--text-muted)", lineHeight: 1.3 }}>{line.reason}</span>
          </div>
        );
      })}
      {sorted.length > MATCHUP_PREVIEW && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          style={{ ...textStyle, alignSelf: "flex-start", background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--text-highlight)" }}
        >
          {expanded ? "Show less" : `+${sorted.length - MATCHUP_PREVIEW} more`}
        </button>
      )}
    </>
  );
}

export function ChampionInfoPopover({
  champion, player, position, onClose,
}: {
  champion: Champion;
  player: Player;
  position: { x: number; y: number };
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const width = 300;
  const defaultRole = champion.roles.includes(player.role) ? player.role : champion.roles[0];
  const [role, setRole] = useState<Role>(defaultRole);

  // Se închide la click în afara lui și la Escape (alt click dreapta îl înlocuiește, din pagină).
  useEffect(() => {
    const handlePointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", handlePointer);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handlePointer);
      window.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const left = Math.max(8, Math.min(position.x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(position.y, window.innerHeight - node.offsetHeight - 8));
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
  }, [position, role]);

  const grade = getChampionGrade(player, champion.id);
  const colors = GRADE_COLORS[grade];
  // FRONTLINE_SIDELANE_NEEDS §3.2: listele de pe rolul selectat (override-urile pe rol, dacă există).
  const offers = [...getOffers(champion, role)].sort((a, b) => b.strength - a.strength);
  const needs = sortedNeeds(getNeeds(champion, role));
  const weaknesses = [...getWeaknesses(champion, role)].sort((a, b) => b.severity - a.severity);
  const matchups = getRoleMatchups(champion.id, role);
  const demand = getResourceDemand(champion.id, role);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={`${champion.name}: champion info`}
      onContextMenu={(event) => event.preventDefault()}
      style={{
        position: "fixed", zIndex: 140, top: position.y, left: position.x, width, maxHeight: 420, overflowY: "auto",
        background: "var(--bg-elevated)", border: "1px solid var(--primary)", boxShadow: "0 8px 24px rgba(0,0,0,0.55)",
        padding: "10px 12px", display: "flex", flexDirection: "column", gap: 9,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span style={{ fontSize: 12, fontFamily: FONT, fontWeight: 700, color: "var(--text-primary)", textTransform: "uppercase" }}>{champion.name}</span>
          <span style={{ ...textStyle, color: "var(--text-muted)" }}>{champion.roles.join(" / ")} · {(champion.damageProfile ?? []).join(" + ")}</span>
        </div>
        <span
          title={`${player.name}'s grade`}
          style={{ minWidth: 24, textAlign: "center", fontSize: 10, fontWeight: 800, fontFamily: FONT, borderRadius: 4, padding: "2px 5px", background: colors.bg, color: colors.text, border: `1px solid ${colors.border}` }}
        >
          {grade}
        </span>
      </div>
      {champion.roles.length > 1 && (
        <div role="tablist" style={{ display: "flex", gap: 4 }}>
          {champion.roles.map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={entry === role}
              onClick={() => setRole(entry)}
              style={{
                ...textStyle, fontSize: 9, fontWeight: 700, textTransform: "uppercase", padding: "2px 7px", cursor: "pointer", borderRadius: 4,
                border: `1px solid ${entry === role ? "var(--text-highlight)" : "var(--border-default)"}`,
                background: entry === role ? "rgba(180,140,60,0.12)" : "transparent",
                color: entry === role ? "var(--text-highlight)" : "var(--text-secondary)",
              }}
            >
              {entry}
            </button>
          ))}
        </div>
      )}
      {offers.length > 0 && (
        <Section title="GOOD AT">
          {offers.map((offer) => (
            <div key={offer.type} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <OfferLabel type={offer.type} />
              <Pips value={offer.strength} />
            </div>
          ))}
        </Section>
      )}
      {needs.length > 0 && (
        <Section title="NEEDS">
          <NeedList needs={needs} />
        </Section>
      )}
      {weaknesses.length > 0 && (
        <Section title="WEAK INTO">
          {weaknesses.map((weakness) => (
            <div key={weakness.exposedTo} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={textStyle}>{COMP_ATTRIBUTE_INFO[weakness.exposedTo]?.label ?? weakness.exposedTo}</span>
              <Pips value={weakness.severity} />
            </div>
          ))}
        </Section>
      )}
      <Section title="COUNTERS">
        <MatchupList key={`good:${role}`} relations={matchups.goodVs} kind="good" role={role} />
      </Section>
      <Section title="COUNTERED BY">
        <MatchupList key={`weak:${role}`} relations={matchups.weakVs} kind="weak" role={role} />
      </Section>
      <span style={{ ...textStyle, color: "var(--text-muted)" }}>Resource demand: {RESOURCE_DEMAND_LABEL[demand] ?? "Neutral"} ({demand})</span>
    </div>,
    document.body
  );
}
