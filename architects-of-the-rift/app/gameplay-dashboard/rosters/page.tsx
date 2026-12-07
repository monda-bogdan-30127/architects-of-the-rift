"use client";

import { useEffect, useMemo, useState } from "react";
import PageContainer from "@/components/ui/PageContainer";
import DashboardSidebar from "@/components/ui/DashboardSidebar";
import RegionalStandings from "@/components/ui/RegionalStandings";
import { players } from "@/app/data/players";
import { teams } from "@/app/data/teams";
import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import PlayerTraitList from "@/components/ui/PlayerTraitList";
import PlayerPortrait from "@/components/ui/PlayerPortrait";
import { COMMS_TOOLTIP, computeTeamFit, getCommsInfo } from "@/app/utils/playerTraitUtils";
import useBackRedirect from "@/app/hooks/useBrowserBackRedirect";
import {
  CURRENT_SPLIT_SELECTION,
  getPlayerStatSummary,
  readStatSources,
  type StatSelection,
  type StatSources,
} from "@/app/draft-engine/gameLogStorage";
import { getCurrentSplitInfo, type CurrentSplit } from "@/app/utils/splitHistoryStorage";
import { ChampionStatsTable, StatFilters, StatSummary } from "@/components/ui/PlayerStatsTab";
import PlayerAwardsTab from "@/components/ui/PlayerAwardsTab";
import { readAwards, type AwardRecord } from "@/app/draft-engine/awardsStorage";
import { champions } from "@/app/data/champions";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import type { ChampionMasteryGrade } from "@/app/types/championMastery";
import SpiritIndicator from "@/components/ui/SpiritIndicator";
import { ChampionInfoPopover } from "@/components/ui/DraftInsights";
import SpiritLogTab from "@/components/ui/SpiritLogTab";

type DraftSave = {
  region: string;
  controlledTeamSlug: string;
  budget: number;
  leftRp?: number;
  roster: Record<Role, string>;
  updatedTeamRosters: Record<string, Record<Role, string>>;
  playerTeamAssignments: Record<string, string>;
  freeAgentPlayerIds: string[];
};

type TeamRosterSlot = {
  role: Role;
  player: Player | null;
};

type TeamRosterGroup = {
  team: (typeof teams)[number];
  slots: TeamRosterSlot[];
};

const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];

const ROLE_LABELS: Record<Role, string> = {
  top: "TOP",
  jungle: "JUNGLER",
  mid: "MID",
  adc: "ADC",
  support: "SUPPORT",
};

function StatPair({
  leftLabel,
  leftValue,
  rightLabel,
  rightValue,
}: {
  leftLabel: string;
  leftValue: string | number;
  rightLabel: string;
  rightValue: string | number;
}) {
  return (
    <div className="flex items-center gap-[16px]">
      <p
        className="text-[var(--text-secondary)]"
        style={{
          fontSize: 14,
          lineHeight: "20px",
          fontWeight: 500,
          minWidth: 64,
        }}
      >
        {leftLabel} {leftValue}
      </p>
      <p
        className="text-[var(--text-secondary)]"
        style={{
          fontSize: 14,
          lineHeight: "20px",
          fontWeight: 500,
        }}
      >
        {rightLabel} {rightValue}
      </p>
    </div>
  );
}

function ArrowButton({
  direction,
  onClick,
  disabled,
}: {
  direction: "left" | "right";
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={direction === "left" ? "Previous team" : "Next team"}
      className="flex items-center justify-center rounded-[12px] transition-opacity"
      style={{
        width: 56,
        height: 48,
        backgroundColor: "var(--primary)",
        color: "var(--bg-main)",
        opacity: disabled ? 0.35 : 1,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {direction === "left" ? (
          <polyline points="15 18 9 12 15 6" />
        ) : (
          <polyline points="9 18 15 12 9 6" />
        )}
      </svg>
    </button>
  );
}

type PlayerTab = "stats" | "mastery" | "spirit" | "awards";
type MasterySort = "grade" | "alpha";

const GRADE_COLORS: Record<ChampionMasteryGrade, { bg: string; text: string; border: string }> = {
  SS: { bg: "#B8860B",  text: "#FFF8E1", border: "#FFD466" },
  S:  { bg: "#8B1A2B",  text: "#FFD1DA", border: "#E84868" },
  A:  { bg: "#5B2D8E",  text: "#E8D4FF", border: "#A86EDB" },
  B:  { bg: "#1A6B5A",  text: "#D4F5ED", border: "#38BFA0" },
  C:  { bg: "#4A4A52",  text: "#D0D0D4", border: "#808088" },
  D:  { bg: "#6B4226",  text: "#EADDD4", border: "#A87850" },
  F:  { bg: "#3A1A1A",  text: "#D08080", border: "#802020" },
};

const GRADE_ORDER: ChampionMasteryGrade[] = ["SS", "S", "A", "B", "C", "D", "F"];

function GradeBadge({ grade }: { grade: ChampionMasteryGrade }) {
  const colors = GRADE_COLORS[grade];
  return (
    <span
      style={{
        position: "absolute",
        top: -4,
        left: -4,
        zIndex: 2,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: grade === "SS" ? 26 : 22,
        height: 22,
        borderRadius: 6,
        background: colors.bg,
        border: `1.5px solid ${colors.border}`,
        color: colors.text,
        fontSize: 10,
        fontWeight: 800,
        letterSpacing: "0.04em",
        fontFamily: '"Spiegel", sans-serif',
        lineHeight: 1,
      }}
    >
      {grade}
    </span>
  );
}

function ChampionMasteryTab({
  player,
  role,
  sort,
  onSortChange,
}: {
  player: Player;
  role: Role;
  sort: MasterySort;
  onSortChange: (s: MasterySort) => void;
}) {
  const masteryList = useMemo(() => {
    // Get all champions playable in this role
    const roleChamps = champions.filter((c) => c.roles.includes(role));

    const entries = roleChamps.map((c) => ({
      id: c.id,
      name: c.name,
      image: c.image,
      grade: getChampionGrade(player, c.id),
    }));

    if (sort === "alpha") {
      return entries.sort((a, b) => a.name.localeCompare(b.name));
    }

    // Sort by grade (best first), then alphabetically within same grade
    return entries.sort((a, b) => {
      const gradeA = GRADE_ORDER.indexOf(a.grade);
      const gradeB = GRADE_ORDER.indexOf(b.grade);
      if (gradeA !== gradeB) return gradeA - gradeB;
      return a.name.localeCompare(b.name);
    });
  }, [player, role, sort]);

  // Group by grade for section labels
  const grouped = useMemo(() => {
    if (sort === "alpha") return null;
    const map = new Map<ChampionMasteryGrade, typeof masteryList>();
    for (const entry of masteryList) {
      const list = map.get(entry.grade) ?? [];
      list.push(entry);
      map.set(entry.grade, list);
    }
    return map;
  }, [masteryList, sort]);

  // ROSTER_IMPORTS_AND_INFO §3: click dreapta pe un campion → informații (offers, needs, matchup-uri).
  const [infoMenu, setInfoMenu] = useState<{ championId: string; x: number; y: number } | null>(null);
  const openInfo = (championId: string, event: React.MouseEvent) => {
    event.preventDefault();
    setInfoMenu({ championId, x: event.clientX, y: event.clientY });
  };
  const infoChampion = infoMenu ? champions.find((c) => c.id === infoMenu.championId) ?? null : null;

  // Count per grade for summary
  const gradeCounts = useMemo(() => {
    const counts: Record<ChampionMasteryGrade, number> = { SS: 0, S: 0, A: 0, B: 0, C: 0, D: 0, F: 0 };
    for (const entry of masteryList) counts[entry.grade]++;
    return counts;
  }, [masteryList]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[12px]">
      {/* Sort toggle */}
      <div className="flex items-center gap-[8px]">
        <span
          className="uppercase text-[var(--text-secondary)]"
          style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em" }}
        >
          Sort:
        </span>
        {(["grade", "alpha"] as MasterySort[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onSortChange(s)}
            className="uppercase"
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.06em",
              padding: "3px 10px",
              borderRadius: 6,
              border: `1px solid ${sort === s ? "var(--text-highlight)" : "var(--border-default)"}`,
              background: sort === s ? "color-mix(in srgb, var(--text-highlight) 12%, transparent)" : "transparent",
              color: sort === s ? "var(--text-highlight)" : "var(--text-secondary)",
              cursor: "pointer",
              transition: "all 0.15s ease",
            }}
          >
            {s === "grade" ? "Grade" : "A-Z"}
          </button>
        ))}
      </div>

      {/* Grade summary */}
      <div className="flex flex-wrap items-center" style={{ gap: "4px 8px" }}>
        {GRADE_ORDER.map((grade) => {
          const count = gradeCounts[grade];
          if (count === 0) return null;
          const colors = GRADE_COLORS[grade];
          return (
            <span
              key={grade}
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.03em",
                color: colors.border,
                fontFamily: '"Spiegel", sans-serif',
              }}
            >
              {grade}: {count}
            </span>
          );
        })}
        <span
          style={{
            fontSize: 11,
            fontWeight: 500,
            color: "var(--text-muted)",
            fontFamily: '"Spiegel", sans-serif',
            marginLeft: 4,
          }}
        >
          ({masteryList.length} total)
        </span>
      </div>

      {/* Champion grid */}
      {sort === "alpha" || !grouped ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(5, 1fr)",
            gap: 10,
          }}
        >
          {masteryList.map((entry) => (
            <ChampionMasteryCard key={entry.id} entry={entry} onContextMenu={openInfo} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-[14px]">
          {GRADE_ORDER.map((grade) => {
            const items = grouped.get(grade);
            if (!items || items.length === 0) return null;
            return (
              <div key={grade} className="flex flex-col gap-[6px]">
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(5, 1fr)",
                    gap: 10,
                  }}
                >
                  {items.map((entry) => (
                    <ChampionMasteryCard key={entry.id} entry={entry} onContextMenu={openInfo} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {infoMenu && infoChampion && (
        <ChampionInfoPopover
          key={`${infoMenu.championId}:${infoMenu.x}:${infoMenu.y}`}
          champion={infoChampion}
          player={player}
          position={{ x: infoMenu.x, y: infoMenu.y }}
          onClose={() => setInfoMenu(null)}
        />
      )}
    </div>
  );
}

function ChampionMasteryCard({
  entry,
  onContextMenu,
}: {
  entry: { id: string; name: string; image: string; grade: ChampionMasteryGrade };
  onContextMenu: (championId: string, event: React.MouseEvent) => void;
}) {
  const colors = GRADE_COLORS[entry.grade];
  const isUnplayable = entry.grade === "F";

  return (
    <div
      className="flex flex-col items-center gap-[4px]"
      style={{ position: "relative" }}
      onContextMenu={(event) => onContextMenu(entry.id, event)}
    >
      <div
        style={{
          position: "relative",
          width: 72,
          height: 72,
          borderRadius: 8,
          overflow: "hidden",
          border: `2px solid ${colors.border}`,
          filter: isUnplayable ? "grayscale(0.7) brightness(0.5)" : "none",
        }}
      >
        <GradeBadge grade={entry.grade} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={entry.image}
          alt={entry.name}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "center 15%",
          }}
        />
      </div>
      <span
        className="text-center uppercase"
        style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.04em",
          color: isUnplayable ? "var(--text-muted)" : "var(--text-secondary)",
          maxWidth: 76,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          lineHeight: "12px",
        }}
      >
        {entry.name}
      </span>
    </div>
  );
}

function PlayerCard({
  player,
  role,
  sources,
  currentSplit,
  selection,
  onSelectionChange,
  inGameAwards,
  isControlledTeam,
}: {
  player: Player | null;
  role: Role;
  sources: StatSources;
  currentSplit: CurrentSplit;
  selection: StatSelection;
  onSelectionChange: (selection: StatSelection) => void;
  inGameAwards: AwardRecord[];
  isControlledTeam: boolean;
}) {
  // PLAYTEST_1_FIXES §9: statisticile pe selecția curentă (split, competiție, stage), din jurnal / arhivă / Legacy.
  const summary = useMemo(
    () => (player ? getPlayerStatSummary(sources, player.id, selection) : null),
    [sources, player, selection]
  );
  const scoreText = summary && summary.games > 0 ? (summary.scoreSum / summary.games).toFixed(2) : "—";
  const kdaText = summary?.kda ? ((summary.kda.kills + summary.kda.assists) / Math.max(1, summary.kda.deaths)).toFixed(1) : "—";
  const gameMvpCount = summary?.gameMvps ?? 0;

  const [selectedTab, setActiveTab] = useState<PlayerTab>("stats");
  const [masterySort, setMasterySort] = useState<MasterySort>("grade");

  // Fall back to stats if navigating away from controlled team while on spirit tab
  const activeTab: PlayerTab = !isControlledTeam && selectedTab === "spirit" ? "stats" : selectedTab;

  return (
    <section
      className="rounded-[16px] bg-[var(--bg-surface)]"
      style={{ padding: 24 }}
    >
      <div className="flex items-stretch gap-[32px]">
        {/* LEFT — image + name + role + playstyle + avg (always visible) */}
        <div
          className="flex shrink-0 flex-col items-center gap-[8px]"
          style={{ width: 220 }}
        >
          <div
            className="overflow-hidden rounded-[8px] bg-[var(--bg-elevated)]"
            style={{ width: 220, height: 220 }}
          >
            {player ? (
              <PlayerPortrait
                src={player.image}
                name={player.name}
                initialsSize={56}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "center top",
                }}
              />
            ) : (
              <div
                className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]"
                style={{ fontSize: 13 }}
              >
                No image
              </div>
            )}
          </div>

          <h2
            className="text-[var(--text-primary)]"
            style={{
              fontFamily: "Beaufort, serif",
              fontSize: 24,
              lineHeight: "28px",
              fontWeight: 500,
              marginTop: 4,
            }}
          >
            {player?.name ?? "Empty Slot"}
          </h2>

          <p
            className="uppercase text-[var(--text-highlight)]"
            style={{
              fontSize: 13,
              lineHeight: "16px",
              fontWeight: 600,
              letterSpacing: "0.04em",
            }}
          >
            {ROLE_LABELS[role]}
          </p>

          {isControlledTeam && player && (
            <SpiritIndicator
              playerId={player.id}
              showLabel
              size="medium"
            />
          )}

          {/* PLAYTEST_1_FIXES §8: trait-urile care definesc jucătorul (în locul stilului vechi). */}
          {player ? <PlayerTraitList player={player} align="center" /> : null}

          {/* PLAYER_TRAITS §3.1: comunicarea, ca nivel (shotcaller apare cu celelalte trait-uri) */}
          {player ? (
            <p
              className="uppercase text-[var(--text-secondary)]"
              title={COMMS_TOOLTIP}
              style={{ fontSize: 12, lineHeight: "16px", fontWeight: 500, letterSpacing: "0.04em", textAlign: "center", cursor: "help" }}
            >
              Comms: <span className="text-[var(--text-primary)]">{getCommsInfo(player).level}</span>
            </p>
          ) : null}

          <p
            className="text-[var(--text-secondary)]"
            style={{
              fontSize: 14,
              lineHeight: "20px",
              fontWeight: 500,
              marginTop: 4,
            }}
          >
            Score : {scoreText}{"   "}
            KDA : {kdaText}
          </p>

          <p
            className="text-[var(--text-secondary)]"
            style={{
              fontSize: 14,
              lineHeight: "20px",
              fontWeight: 500,
            }}
          >
            Game MVPs : {gameMvpCount}{"   "}
          </p>
        </div>

        {/* RIGHT — tab switcher + content */}
        <div className="flex min-w-0 flex-1 flex-col gap-[16px]">
          {/* Tab bar */}
          <div
            className="flex items-center"
            style={{
              gap: 0,
              borderBottom: "1px solid var(--border-default)",
            }}
          >
            {(
              // §10.2: AWARDS pe orice jucător, după SPIRIT LOG (care e doar la echipa ta).
              isControlledTeam
                ? (["stats", "mastery", "spirit", "awards"] as PlayerTab[])
                : (["stats", "mastery", "awards"] as PlayerTab[])
            ).map((tab) => {
              const isActive = activeTab === tab;
              const label =
                tab === "stats"
                  ? "STATS"
                  : tab === "mastery"
                    ? "CHAMPION MASTERY"
                    : tab === "awards"
                      ? "AWARDS"
                      : "SPIRIT LOG";
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  style={{
                    padding: "8px 16px",
                    fontSize: 13,
                    fontWeight: 700,
                    letterSpacing: "0.06em",
                    fontFamily: '"Spiegel", sans-serif',
                    color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
                    background: "transparent",
                    border: "none",
                    borderBottom: isActive ? "2px solid var(--text-highlight)" : "2px solid transparent",
                    cursor: "pointer",
                    transition: "color 0.15s ease, border-color 0.15s ease",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Tab content */}
          {activeTab === "stats" ? (
            <div className="flex min-w-0 flex-1 flex-col gap-[16px]">
              <div className="flex flex-col gap-[8px]">
                <StatPair
                  leftLabel="MECHANICS"
                  leftValue={player?.stats.mec ?? "—"}
                  rightLabel="MACRO"
                  rightValue={player?.stats.mac ?? "—"}
                />
                <StatPair
                  leftLabel="TEAMFIGHTING"
                  leftValue={player?.stats.tfg ?? "—"}
                  rightLabel="CLUTCH"
                  rightValue={player?.stats.clt ?? "—"}
                />
                <StatPair
                  leftLabel="CONSISTENCY"
                  leftValue={player?.stats.con ?? "—"}
                  rightLabel="IQ"
                  rightValue={player?.stats.iq ?? "—"}
                />
              </div>

              <StatFilters sources={sources} currentSplit={currentSplit} selection={selection} onChange={onSelectionChange} />
              {summary ? <StatSummary summary={summary} /> : null}
              {/* Tabelul de campioni (§9.3), ca pe gol.gg, fără KP. */}
              {summary ? <ChampionStatsTable lines={summary.champions} /> : null}
            </div>
          ) : activeTab === "mastery" && player ? (
            <ChampionMasteryTab
              player={player}
              role={role}
              sort={masterySort}
              onSortChange={setMasterySort}
            />
          ) : activeTab === "awards" && player ? (
            <PlayerAwardsTab player={player} inGameAwards={inGameAwards} />
          ) : activeTab === "spirit" && player && isControlledTeam ? (
            <SpiritLogTab playerId={player.id} />
          ) : (
            <p className="text-[var(--text-secondary)]" style={{ fontSize: 13 }}>
              No player selected.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** PLAYER_TRAITS §2 — câți jucători vor resurse, plus avertismentele / notele Team Fit. */
function TeamFitBlock({ slots }: { slots: TeamRosterSlot[] }) {
  const roster: Partial<Record<Role, string>> = {};
  for (const slot of slots) if (slot.player) roster[slot.role] = slot.player.id;
  const fit = computeTeamFit(roster);
  return (
    <div
      className="flex flex-col items-center gap-[4px] rounded-[12px] bg-[var(--bg-surface)]"
      style={{ padding: "10px 16px" }}
    >
      <p
        className="uppercase text-[var(--text-secondary)]"
        style={{ fontSize: 12, lineHeight: "16px", fontWeight: 600, letterSpacing: "0.04em" }}
        title="How the players' resource traits fit together"
      >
        Team Fit · {fit.hogs.length} Resource {fit.hogs.length === 1 ? "Hog" : "Hogs"}
      </p>
      {fit.warnings.map((warning) => (
        <p key={warning} className="body-small text-center text-[var(--warning)]">{warning}</p>
      ))}
      {fit.notes.map((note) => (
        <p key={note} className="body-small text-center text-[var(--text-secondary)]">{note}</p>
      ))}
    </div>
  );
}

function PlayerThumbnails({
  slots,
  selectedRole,
  onSelect,
}: {
  slots: TeamRosterSlot[];
  selectedRole: Role;
  onSelect: (role: Role) => void;
}) {
  return (
    <div className="flex items-center justify-center gap-[16px]">
      {slots.map((slot) => {
        const isSelected = slot.role === selectedRole;
        return (
          <button
            key={slot.role}
            type="button"
            onClick={() => onSelect(slot.role)}
            aria-label={`Select ${ROLE_LABELS[slot.role]}`}
            className="overflow-hidden rounded-[8px] bg-[var(--bg-elevated)] transition-all"
            style={{
              width: 110,
              height: 110,
              border: isSelected
                ? "2px solid var(--text-highlight)"
                : "2px solid transparent",
              opacity: isSelected ? 1 : 0.45,
              cursor: "pointer",
              padding: 0,
            }}
          >
            {slot.player ? (
              <PlayerPortrait
                src={slot.player.image}
                name={slot.player.name}
                initialsSize={14}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "center top",
                  display: "block",
                }}
              />
            ) : (
              <div
                className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]"
                style={{ fontSize: 11 }}
              >
                {ROLE_LABELS[slot.role]}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}

export default function RostersPage() {
  useBackRedirect("/");

  const [save, setSave] = useState<DraftSave | null>(null);
  // PLAYTEST_1_FIXES §9: sursele de statistici (citite o dată) și selecția, comună tuturor jucătorilor.
  const [currentSplit, setCurrentSplit] = useState<CurrentSplit>(() => ({ year: 2027, split: "winter" }));
  const [statSources, setStatSources] = useState<StatSources>({ log: [], archive: {}, legacy: null, currentSplitKey: "" });
  const [inGameAwards, setInGameAwards] = useState<AwardRecord[]>([]);
  const [statSelection, setStatSelection] = useState<StatSelection>({ split: CURRENT_SPLIT_SELECTION, competition: "all", stage: "regular" });

  const [selectedTeamIndex, setSelectedTeamIndex] = useState(0);
  const [selectedRole, setSelectedRole] = useState<Role>("top");

  useEffect(() => {
    // Salvarea și statisticile, recitite și când alt tab scrie în localStorage (evenimentul `storage`).
    const loadFromStorage = (resetSelection: boolean) => {
      const rawSave = localStorage.getItem("rift-draft-save");
      let parsed: DraftSave | null = null;
      try {
        parsed = rawSave ? (JSON.parse(rawSave) as DraftSave) : null;
      } catch {
        parsed = null;
      }
      setSave(parsed);
      // La deschidere: echipa controlată e prima (index 0 după sortare).
      if (resetSelection) {
        setSelectedTeamIndex(0);
        setSelectedRole("top");
      }

      const splitInfo = getCurrentSplitInfo();
      setCurrentSplit(splitInfo);
      setStatSources(readStatSources(splitInfo.year, splitInfo.split));
      setInGameAwards(readAwards());
    };
    loadFromStorage(true);
    const onStorage = () => loadFromStorage(false);
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const controlledTeam = useMemo(() => {
    if (!save) return null;
    return teams.find((team) => team.slug === save.controlledTeamSlug) ?? null;
  }, [save]);

  const groupedTeamPlayers = useMemo<TeamRosterGroup[]>(() => {
    if (!save) return [];

    const regionTeams = teams.filter(
      (team) => team.region.toLowerCase() === save.region.toLowerCase()
    );

    const sortedTeams = [...regionTeams].sort((a, b) => {
      if (a.slug === save.controlledTeamSlug) return -1;
      if (b.slug === save.controlledTeamSlug) return 1;
      return a.sortOrder - b.sortOrder;
    });

    return sortedTeams.map((team) => {
      const roster =
        save.updatedTeamRosters[team.id] ?? ({} as Record<Role, string>);

      const slots = ROLE_ORDER.map((role) => {
        const playerId = roster[role];
        const player =
          players.find((entry) => entry.id === playerId && entry.role === role) ??
          null;

        return {
          role,
          player,
        };
      });

      return {
        team,
        slots,
      };
    });
  }, [save]);

  const teamCount = groupedTeamPlayers.length;
  const safeTeamIndex =
    teamCount > 0 ? Math.min(Math.max(selectedTeamIndex, 0), teamCount - 1) : 0;
  const currentGroup = groupedTeamPlayers[safeTeamIndex] ?? null;
  const currentSlot =
    currentGroup?.slots.find((s) => s.role === selectedRole) ?? null;

  const isControlledTeam = useMemo(() => {
    if (!save || !currentGroup) return false;
    return currentGroup.team.slug === save.controlledTeamSlug;
  }, [save, currentGroup]);

  const goPrevTeam = () => {
    if (teamCount <= 1) return;
    setSelectedTeamIndex((idx) => (idx - 1 + teamCount) % teamCount);
    setSelectedRole("top");
  };

  const goNextTeam = () => {
    if (teamCount <= 1) return;
    setSelectedTeamIndex((idx) => (idx + 1) % teamCount);
    setSelectedRole("top");
  };

  const standingsRegion = save?.region ?? controlledTeam?.region ?? "lck";

  const dashboardLabel =
    controlledTeam?.name != null
      ? `${controlledTeam.name}'s Dashboard`
      : "Gameplay Dashboard";

  return (
    <PageContainer className="min-h-screen bg-[var(--bg-main)] text-[var(--text-primary)]">
      <div
        className="mx-auto w-full"
        style={{
          maxWidth: 1120,
          paddingTop: 16,
          paddingBottom: 16,
        }}
      >
        <div
          className="grid items-start"
          style={{
            gridTemplateColumns: "80px minmax(0, 1fr) 220px",
            columnGap: 32,
            alignItems: "start",
          }}
        >
          <aside
            style={{
              position: "sticky",
              top: 16,
              width: 80,
              alignSelf: "start",
            }}
          >
            <DashboardSidebar />
          </aside>

          <main className="min-w-0">
            <div className="flex flex-col gap-[24px]">
              <div
                className="bg-[var(--bg-main)]"
                style={{
                  position: "sticky",
                  top: 0,
                  zIndex: 20,
                  paddingBottom: 8,
                }}
              >
                <div className="flex flex-col gap-[8px]">
                  <p className="body-small text-[var(--text-primary)]">
                    {dashboardLabel}
                  </p>

                  <h1 className="h1 text-[var(--text-primary)]">Rosters</h1>
                </div>
              </div>

              {!save || !controlledTeam || !currentGroup ? (
                <p className="body-large text-[var(--text-secondary)]">
                  No draft save found yet.
                </p>
              ) : (
                <div className="flex flex-col gap-[24px]">
                  {/* Team navigator */}
                  <div className="flex items-center justify-between gap-[16px]">
                    <ArrowButton
                      direction="left"
                      onClick={goPrevTeam}
                      disabled={teamCount <= 1}
                    />

                    <h2
                      className="flex-1 text-center text-[var(--text-primary)]"
                      style={{
                        fontFamily: "Beaufort, serif",
                        fontSize: 28,
                        lineHeight: "32px",
                        fontWeight: 500,
                      }}
                    >
                      {currentGroup.team.name}
                    </h2>

                    <ArrowButton
                      direction="right"
                      onClick={goNextTeam}
                      disabled={teamCount <= 1}
                    />
                  </div>

                  {/* Player thumbnails (above card) */}
                  <PlayerThumbnails
                    slots={currentGroup.slots}
                    selectedRole={selectedRole}
                    onSelect={setSelectedRole}
                  />

                  {/* PLAYER_TRAITS §2: Team Fit (cum se potrivesc trait-urile celor 5) */}
                  <TeamFitBlock slots={currentGroup.slots} />

                  {/* Player card */}
                  <PlayerCard
                    player={currentSlot?.player ?? null}
                    role={selectedRole}
                    sources={statSources}
                    currentSplit={currentSplit}
                    selection={statSelection}
                    onSelectionChange={setStatSelection}
                    inGameAwards={inGameAwards}
                    isControlledTeam={isControlledTeam}
                  />
                </div>
              )}
            </div>
          </main>

          <aside
            style={{
              position: "sticky",
              top: 16,
              width: 220,
              alignSelf: "start",
            }}
          >
            <RegionalStandings region={standingsRegion} />
          </aside>
        </div>
      </div>
    </PageContainer>
  );
}