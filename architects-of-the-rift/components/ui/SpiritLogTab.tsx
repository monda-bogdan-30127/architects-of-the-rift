// ═══════════════════════════════════════════════════════════════════════════
// SpiritLogTab
//
// Renders inside the player profile section on the rosters page when the
// "SPIRIT LOG" tab is selected.  Shows:
//
//   ─ a SPIRIT progress bar (gradient red → yellow → green) with the current
//     value as a marker beneath it
//   ─ chronologically-grouped event feed: SERIES VS <TEAM> headers with
//     summed deltas, expanded into numbered sub-events, interleaved with
//     LEADERSHIP INFLUENCE rows when those triggers fired.
//
// Only rendered when viewing the controlled team's roster — the parent page
// is responsible for that gating.
//
// FILE: components/ui/SpiritLogTab.tsx
// ═══════════════════════════════════════════════════════════════════════════

"use client";

import InfoTip from "@/components/ui/InfoTip";
import Button from "@/components/ui/Button";
import { readStorageItem } from "@/app/utils/safeStorage";
import { canTalk, talkToPlayer } from "@/app/draft-engine/playerSpiritTalk";

import { useEffect, useMemo, useState } from "react";
import { getTeams, splitSeriesTeamSlugs } from "@/app/data/teamRegistry";
import {
  getFatigueLevel,
  getSpirit,
  getSpiritHistoryForPlayer,
  getSpiritStatus,
  readSpiritLoad,
  SPIRIT_MIN,
  SPIRIT_MAX,
} from "@/app/draft-engine/playerSpiritStorage";
import type { FatigueLevel, SpiritEvent, SpiritReason } from "@/app/types/spirit";

type Props = {
  playerId: string;
};

// ─── Reason → human label ───────────────────────────────────────────────────

const REASON_LABEL: Record<SpiritReason, string> = {
  series_win:              "Series win",
  series_loss:             "Series loss",
  sweep_win:               "Sweep win",
  sweep_loss:              "Sweep loss",
  close_loss_cushion:      "Close loss — fought hard",
  high_score:              "Strong scores",
  low_score:               "Weak scores",
  above_expectations:      "Playing above expectations",
  below_expectations:      "Under pressure",
  comfort_zone:            "Comfortable",
  won_title:               "Won a title",
  lost_final:              "Lost a final",
  tired:                   "Tired",
  mental_slump:            "Rough patch",
  still_struggling:        "Still struggling",
  back_on_track:           "Back on track",
  homesick:                "Misses home",
  criticized:              "Criticized in the media",
  team_tension:            "Tension in the team",
  fan_support:             "Fan support",
  milestone:               "Personal milestone",
  talk_good:               "Had a good talk",
  talk_bad:                "The talk didn't go well",
  series_limit:            "Series limit",
  balance:                 "Finding balance",
  game_mvp:                "Game MVP",
  series_mvp:              "Series MVP",
  mvp_loss_cushion:        "Carried in a loss",
  comfort_picks:           "Signature picks",
  off_comfort:             "Off-comfort picks",
  off_comfort_streak:      "Off-comfort streak",
  resilience_win:          "Resilience win",
  underperform_signature:  "Slumped on signature",
  overperform_off_comfort: "Excelled off-comfort",
  carried_alone_lost:      "Carried alone, lost",
  pool_pressure:           "Pool pressure",
  leadership_boost:        "Leadership boost",
  leadership_drain:        "Leadership drain",
  win_streak_3:            "3-win streak",
  loss_streak_3:           "3-loss streak",
  starved_of_resources:    "Starved of resources",
  playstyle_fulfilled:     "Playstyle fulfilled",
  ego_clash:               "Ego clash",
  left_alone:              "Left without setup",
  well_set_up:             "Well set up",
  figured_them_out:        "Figured them out",
  ran_out_of_steam:        "Ran out of steam",
  trusted_follower:        "Trusted follower",
  shotcall_ignored:        "Shotcalls ignored",
  well_supported:          "Well supported",
  neglected:               "Neglected",
};

const LEADERSHIP_REASONS = new Set<SpiritReason>(["leadership_boost", "leadership_drain", "trusted_follower"]);

// ─── Group structure for the feed ───────────────────────────────────────────

type FeedRow =
  | { kind: "leadership"; event: SpiritEvent }
  /** SPIRIT_VOLATILITY §7: evenimentele fără serie (discuția). */
  | { kind: "talk"; event: SpiritEvent }
  | { kind: "series"; seriesId: string; opponentSlug: string | null; totalDelta: number; events: SpiritEvent[] };

function teamSlugFromSeriesId(seriesId: string, controlledTeamSlug: string): string | null {
  // Series IDs end with "<leftSlug>-<rightSlug>"; the opponent is whichever
  // isn't the controlled team.
  const slugs = splitSeriesTeamSlugs(seriesId); // GAME_SETUP §6.2: și `custom-team`
  if (!slugs) return null;
  const { left, right } = slugs;
  if (left === controlledTeamSlug)  return right;
  if (right === controlledTeamSlug) return left;
  // Fallback for playoff IDs that may include extra suffixes.
  return left ?? null;
}

function buildFeedRows(events: SpiritEvent[], controlledTeamSlug: string): FeedRow[] {
  // Iterate in REVERSE chronological order so the most recent rows appear at
  // the top of the feed.  We still keep the order WITHIN a series ascending
  // (1. EVENT, 2. EVENT…) because that reads more naturally.
  const reversed = [...events].reverse();
  const rows: FeedRow[] = [];
  // Grupul seriei în curs. Leadership-ul unei serii stă deasupra ei, dar nu o rupe în două (SPIRIT_VOLATILITY §5:
  // tensiunea din echipă și slump-ul vin după leadership în istoric).
  const group: { seriesId: string | null; events: SpiritEvent[]; leadership: SpiritEvent[] } = {
    seriesId: null,
    events: [],
    leadership: [],
  };

  function flushSeriesGroup() {
    for (const event of group.leadership) rows.push({ kind: "leadership", event });
    if (group.seriesId !== null && group.events.length > 0) {
      const ordered = [...group.events].reverse();   // chronological inside group
      rows.push({
        kind: "series",
        seriesId: group.seriesId,
        opponentSlug: teamSlugFromSeriesId(group.seriesId, controlledTeamSlug),
        totalDelta: ordered.reduce((s, e) => s + e.delta, 0),
        events: ordered,
      });
    }
    group.seriesId = null;
    group.events = [];
    group.leadership = [];
  }

  for (const event of reversed) {
    if (!event.seriesId) {
      flushSeriesGroup();
      rows.push({ kind: "talk", event });
      continue;
    }
    if (group.seriesId !== event.seriesId) flushSeriesGroup();
    group.seriesId = event.seriesId;
    if (LEADERSHIP_REASONS.has(event.reason)) group.leadership.push(event);
    else group.events.push(event);
  }
  flushSeriesGroup();

  return rows;
}

// ─── Spirit bar ─────────────────────────────────────────────────────────────

function SpiritBar({ value }: { value: number }) {
  const clamped = Math.max(SPIRIT_MIN, Math.min(SPIRIT_MAX, value));
  const range = SPIRIT_MAX - SPIRIT_MIN;
  const percent = ((clamped - SPIRIT_MIN) / range) * 100;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 }}>
      <p
        style={{
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: "0.08em",
          color: "var(--text-secondary)",
          textTransform: "uppercase",
          fontFamily: '"Spiegel", sans-serif',
          margin: 0,
        }}
      >
        Spirit
      </p>

      <div
        style={{
          position: "relative",
          height: 16,
          borderRadius: 8,
          overflow: "visible",
          background:
            "linear-gradient(90deg, #F44336 0%, #FF9800 22%, #FFC107 44%, #B0B0B0 66%, #4CAF50 100%)",
        }}
      >
        {/* Right-side mask covers the track past `percent` so the gradient
            only reads the active portion. */}
        <div
          aria-hidden
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${percent}%`,
            right: 0,
            background: "rgba(11,11,15,0.78)",
            borderTopRightRadius: 8,
            borderBottomRightRadius: 8,
          }}
        />

        {/* Marker triangle + value label below the track. */}
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: `${percent}%`,
            transform: "translateX(-50%)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            paddingTop: 2,
            pointerEvents: "none",
          }}
        >
          <span
            style={{
              width: 0,
              height: 0,
              borderLeft: "5px solid transparent",
              borderRight: "5px solid transparent",
              borderBottom: "6px solid var(--text-primary)",
              marginBottom: 2,
            }}
          />
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: "var(--text-primary)",
              fontFamily: '"Spiegel", sans-serif',
            }}
          >
            {clamped}
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── Delta cell formatter ───────────────────────────────────────────────────

function formatDelta(value: number): string {
  if (value === 0) return "0";
  return value > 0 ? `+${value}` : `${value}`;
}

function deltaColor(value: number): string {
  if (value > 0) return "#4CAF50";
  if (value < 0) return "#F44336";
  return "var(--text-secondary)";
}

// ─── Main component ─────────────────────────────────────────────────────────

export default function SpiritLogTab({ playerId }: Props) {
  const [spirit, setSpirit] = useState<number>(() => getSpirit(playerId));
  const [events, setEvents] = useState<SpiritEvent[]>(() => getSpiritHistoryForPlayer(playerId));
  // SPIRIT_VOLATILITY §9: oboseala, slump-ul și discuția din split.
  const [fatigue, setFatigue] = useState<FatigueLevel>("Low");
  const [slumpRemaining, setSlumpRemaining] = useState(0);
  const [talkAvailable, setTalkAvailable] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setSpirit(getSpirit(playerId));
      setEvents(getSpiritHistoryForPlayer(playerId));
      setFatigue(getFatigueLevel(readSpiritLoad(playerId)));
      setSlumpRemaining(getSpiritStatus(playerId).slumpRemaining);
      setTalkAvailable(canTalk(playerId));
    };
    refresh();

    window.addEventListener("storage", refresh);
    window.addEventListener("rift-spirit-updated", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("rift-spirit-updated", refresh);
    };
  }, [playerId]);

  const allTeams = getTeams();
  const teamsBySlug = useMemo(
    () => Object.fromEntries(allTeams.map((t) => [t.slug, t])),
    [allTeams],
  );

  const controlledTeamSlug = useMemo(() => {
    if (typeof window === "undefined") return "";
    try {
      const raw = readStorageItem("rift-draft-save");
      if (!raw) return "";
      const parsed = JSON.parse(raw);
      return typeof parsed?.controlledTeamSlug === "string" ? parsed.controlledTeamSlug : "";
    } catch {
      return "";
    }
  }, []);

  const feedRows = useMemo(
    () => buildFeedRows(events, controlledTeamSlug),
    [events, controlledTeamSlug],
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24, paddingTop: 12 }}>
      <SpiritBar value={spirit} />
      <p style={{ display: "flex", alignItems: "center", gap: 6, margin: 0, color: "var(--text-secondary)", fontSize: 12, fontFamily: '"Spiegel", sans-serif' }}>
        What raises and lowers Spirit <InfoTip term="spirit" size={12} />
      </p>

      <div data-spirit-state style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, fontFamily: '"Spiegel", sans-serif', fontSize: 13 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, color: fatigue === "High" ? "var(--warning)" : "var(--text-primary)" }}>
            Fatigue: {fatigue} <InfoTip term="fatigue" size={12} />
          </span>
          {slumpRemaining > 0 && (
            <span style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--danger)" }}>
              Slump: {slumpRemaining} series left <InfoTip term="slump" size={12} />
            </span>
          )}
        </div>
        <span title={talkAvailable ? "Once per split for each player" : "Talked this split"}>
          <Button variant="secondary" disabled={!talkAvailable} onClick={() => talkToPlayer(playerId)}>
            {talkAvailable ? "Talk" : "Talked this split"}
          </Button>
        </span>
      </div>

      {feedRows.length === 0 && (
        <p
          style={{
            color: "var(--text-secondary)",
            fontSize: 14,
            fontFamily: '"Spiegel", sans-serif',
          }}
        >
          No spirit changes yet. Play some series to see history here.
        </p>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {feedRows.map((row, i) => {
          if (row.kind === "talk") {
            return (
              <div
                key={`talk-${row.event.timestamp}-${i}`}
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 8, paddingBottom: 8 }}
              >
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    letterSpacing: "0.08em",
                    color: "var(--text-secondary)",
                    textTransform: "uppercase",
                    fontFamily: '"Spiegel", sans-serif',
                  }}
                >
                  {row.event.details ?? REASON_LABEL[row.event.reason]}
                </span>
                <span style={{ fontSize: 14, fontWeight: 700, color: deltaColor(row.event.delta), fontFamily: '"Spiegel", sans-serif' }}>
                  {formatDelta(row.event.delta)}
                </span>
              </div>
            );
          }
          if (row.kind === "leadership") {
            return (
              <div
                key={`lead-${row.event.timestamp}-${i}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  paddingTop: 8,
                  paddingBottom: 8,
                }}
              >
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    letterSpacing: "0.08em",
                    color: "var(--text-secondary)",
                    textTransform: "uppercase",
                    fontFamily: '"Spiegel", sans-serif',
                  }}
                >
                  Leadership Influence
                </span>
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: deltaColor(row.event.delta),
                    fontFamily: '"Spiegel", sans-serif',
                  }}
                >
                  {formatDelta(row.event.delta)}
                </span>
              </div>
            );
          }

          // series row
          const opponent = row.opponentSlug ? teamsBySlug[row.opponentSlug] : null;
          const opponentLabel = opponent
            ? opponent.abbreviation || opponent.name
            : (row.opponentSlug ?? "TEAM");

          return (
            <div key={`series-${row.seriesId}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "var(--text-primary)",
                    textTransform: "uppercase",
                    fontFamily: '"Spiegel", sans-serif',
                  }}
                >
                  Series vs {opponentLabel}
                </span>
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: deltaColor(row.totalDelta),
                    fontFamily: '"Spiegel", sans-serif',
                  }}
                >
                  {formatDelta(row.totalDelta)}
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingLeft: 8 }}>
                {row.events.map((event, idx) => (
                  <div
                    key={`${event.timestamp}-${idx}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 12,
                        color: "var(--text-secondary)",
                        fontFamily: '"Spiegel", sans-serif',
                      }}
                    >
                      {idx + 1}. {event.details ?? REASON_LABEL[event.reason]}
                    </span>
                    <span
                      style={{
                        fontSize: 13,
                        color: "var(--text-secondary)",
                        fontFamily: '"Spiegel", sans-serif',
                      }}
                    >
                      {formatDelta(event.delta)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}