"use client";

import CoachMarks from "@/components/ui/CoachMarks";
import { safeSetItem } from "@/app/utils/safeStorage";
import TeamLogo from "@/components/ui/TeamLogo";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useParams, useRouter } from "next/navigation";
import PlayerSelectionBar from "@/components/ui/PlayerSelectionBar";
import Dialog from "@/components/ui/Dialog";
import { getTeams } from "@/app/data/teamRegistry";
import { getPlayerById, getPlayers } from "@/app/data/playerRegistry";
import { champions } from "@/app/data/champions";
import type { Player } from "@/app/types/player";
import type { Role } from "@/app/types/champion";
import type { ChampionMasteryGrade } from "@/app/types/championMastery";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import useBackRedirect from "@/app/hooks/useBrowserBackRedirect";
import { isActiveTrait } from "@/app/types/playerTraits";
import { COMMS_TOOLTIP, computeTeamFit, getCommsInfo, getCommsLevel, previewTeamFitChange, type TeamFitChange } from "@/app/utils/playerTraitUtils";
import TraitChip from "@/components/ui/TraitChip";
import PlayerPortrait from "@/components/ui/PlayerPortrait";
import PlayerTraitList from "@/components/ui/PlayerTraitList";
import { ADVICE_COLOR, COMMS_COLORS } from "@/components/ui/TeamFitPanel";
import { MAX_IMPORTS, countImports, getCountryName, isImportForRegion, isLeagueRegion } from "@/app/data/regions";
import InfoTip from "@/components/ui/InfoTip";
import NationalityFlags from "@/components/ui/NationalityFlags";
import SetupLayout from "@/components/ui/SetupLayout";
import { calculateOverall } from "@/app/utils/playerUtils";
import { buildDraftSave, getRegionBudget, planReplacementsForSelection } from "@/app/draft-engine/buildDraftSave";
import { isCustomPlayerId, readCustomPlayerLibrary } from "@/app/utils/customPlayers";
import CustomPlayerTag from "@/components/ui/CustomPlayerTag";
import { CUSTOM_TEAM_ID, makeCustomTeam } from "@/app/data/teamRegistry";
import { parseCustomTeamForm, readCustomTeamFormRaw, subscribeCustomTeamSetup } from "@/app/utils/customTeamSetup";
import { readSetupLogo, writeCustomTeamLogo, writeSetupLogo } from "@/app/utils/customTeamLogo";
import useSetupChoices from "@/app/hooks/useSetupChoices";
import { settingsFromChoices } from "@/app/utils/gameSettings";
import useLeagueWorld from "@/app/hooks/useLeagueWorld";
import { teamOfPlayer, writeLeagueWorld } from "@/app/utils/leagueEditor";
import "flag-icons/css/flag-icons.min.css";

/** Rosterul ales ca id-uri (pentru Team Fit). */
function rosterIdsOf(selected: Partial<Record<Role, Player>>): Partial<Record<Role, string>> {
  return Object.fromEntries(Object.entries(selected).flatMap(([role, player]) => (player ? [[role, player.id]] : []))) as Partial<Record<Role, string>>;
}

/** TEAM_FIT_LIVE §3 — „If you pick him”: ce s-ar schimba în Team Fit (sau dacă l-ai scoate, când e deja ales). */
function TeamFitPreview({ change, removing }: { change: TeamFitChange; removing: boolean }) {
  const lines: { key: string; text: string; color: string }[] = [];
  const tone = (level: "better" | "worse" | "same") => (level === "better" ? "var(--success)" : level === "worse" ? "var(--danger)" : "var(--text-secondary)");
  if (change.resources.from !== change.resources.to || change.resources.level !== "same") {
    lines.push({ key: "resources", text: `Resources ${change.resources.from} → ${change.resources.to} ${change.resources.level === "worse" ? "⚠" : change.resources.level === "better" ? "✓" : ""}`, color: tone(change.resources.level) });
  }
  if (change.comms.level !== "same") {
    lines.push({ key: "comms", text: `Team comms ${change.comms.from ?? "—"} → ${change.comms.to ?? "—"} ${change.comms.level === "better" ? "✓" : "⚠"}`, color: tone(change.comms.level) });
  }
  for (const advice of change.added) lines.push({ key: `+${advice.id}`, text: `+ ${advice.text}`, color: ADVICE_COLOR[advice.level] });
  for (const advice of change.resolved) lines.push({ key: `-${advice.id}`, text: `✓ Resolves: ${advice.text}`, color: "var(--success)" });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 1, marginTop: 4 }}>
      <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.08em", color: "var(--text-muted)" }}>{removing ? "IF YOU REMOVE HIM" : "IF YOU PICK HIM"}</span>
      {lines.length ? (
        lines.map((line) => (
          <span key={line.key} style={{ fontSize: 11, color: line.color, lineHeight: 1.35 }}>{line.text}</span>
        ))
      ) : (
        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>No change to team fit</span>
      )}
    </div>
  );
}

/** PLAYER_TRAITS §3.1: „Comms: Good” (shotcaller apare cu celelalte trait-uri). */
function formatCommsLine(player: Player): string {
  return `Comms: ${getCommsInfo(player).level}`;
}

// ─── Types ────────────────────────────────────────────────────────────────────

type SelectedPlayers = Partial<Record<Role, Player>>;

type SortKey = "rosterPoints" | "rating" | "mec" | "mac" | "comms" | "tfg" | "clt" | "con" | "iq";
type SortDir = "asc" | "desc";

type EnrichedPlayer = Player & {
  rating:       number;
  playerRegion: string;
  /** ROSTER_IMPORTS_AND_INFO §1.5: import față de regiunea echipei userului. */
  isImport:     boolean;
};

// ─── Constants ────────────────────────────────────────────────────────────────

const roleOrder: Role[] = ["top", "jungle", "mid", "adc", "support"];

const REGION_FILTER_OPTIONS = ["ALL", "LCK", "LPL", "LEC", "LCS", "FREE AGENTS"] as const;
type RegionFilter = (typeof REGION_FILTER_OPTIONS)[number];

const ROLE_LABELS: Record<Role, string> = {
  top:     "TOP",
  jungle:  "JGL",
  mid:     "MID",
  adc:     "ADC",
  support: "SUP",
};

// TEAM_FIT_LIVE §4: cu COMMS și TRAITS coloanele de stats sunt mai înguste: etichete scurte, numele complet în tooltip.
const TABLE_COLUMNS: { key: SortKey; label: string; title: string; tip?: string }[] = [
  { key: "rosterPoints", label: "RP",        title: "Roster points", tip: "roster-points" },
  { key: "rating",       label: "RATING",    title: "Rating", tip: "ovr" },
  { key: "mec",          label: "MECH",      title: "Mechanics" },
  { key: "mac",          label: "MACRO",     title: "Macro" },
  // TEAM_FIT_LIVE §4: nivelul de comunicare (sortat după valoarea de dedesubt)
  { key: "comms",        label: "COMMS",     title: "Communication", tip: "comms" },
  { key: "tfg",          label: "TEAMFIGHT", title: "Teamfighting" },
  { key: "clt",          label: "CLUTCH",    title: "Clutch" },
  { key: "con",          label: "CONSIST.",  title: "Consistency" },
  { key: "iq",           label: "IQ",        title: "Game IQ" },
];

// PLAYTEST_2 C3: lățimi pe coloană (54% în total), ca „TEAMFIGHT” și „CLUTCH” să nu se lipească.
const STAT_COLUMN_WIDTH: Partial<Record<SortKey, number>> = {
  rosterPoints: 4.5, rating: 6, mec: 5.5, mac: 6, comms: 6, tfg: 8.5, clt: 6.5, con: 7, iq: 4,
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getPlayerRegion(player: Player): string {
  if (player.teamId === "free-agent") return "free-agent";
  const team = getTeams().find((t) => t.id === player.teamId);
  return team?.region ?? "";
}

/** Badge „IMPORT” lângă nume: jucătorul ar fi import în regiunea echipei userului. */
function ImportBadge() {
  return (
    <span
      title="Import: takes one of the 2 import slots in your lineup"
      style={{
        marginLeft: 6, padding: "1px 5px", borderRadius: 3, fontSize: 8, fontWeight: 800, letterSpacing: "0.08em",
        color: "var(--warning)", border: "1px solid rgba(245,158,11,0.45)", verticalAlign: "middle",
      }}
    >
      IMPORT
    </span>
  );
}

function calcRating(player: Player): number {
  return calculateOverall(player.stats);
}

function getStatValue(player: EnrichedPlayer, key: SortKey): number {
  switch (key) {
    case "rosterPoints": return player.rosterPoints;
    case "rating":       return player.rating;
    case "mec":          return player.stats.mec;
    case "mac":          return player.stats.mac;
    case "comms":        return player.advancedProfile.hiddenTraits.communication;
    case "tfg":          return player.stats.tfg;
    case "clt":          return player.stats.clt;
    case "con":          return player.stats.con;
    case "iq":           return player.stats.iq;
  }
}

// ─── Champion Mastery Popup ───────────────────────────────────────────────────

const MASTERY_GRADE_ORDER: ChampionMasteryGrade[] = ["SS", "S", "A", "B", "C", "D", "F"];

const GRADE_COLORS: Record<ChampionMasteryGrade, { bg: string; text: string; border: string }> = {
  SS: { bg: "#B8860B",  text: "#FFF8E1", border: "#FFD466" },
  S:  { bg: "#8B1A2B",  text: "#FFD1DA", border: "#E84868" },
  A:  { bg: "#5B2D8E",  text: "#E8D4FF", border: "#A86EDB" },
  B:  { bg: "#1A6B5A",  text: "#D4F5ED", border: "#38BFA0" },
  C:  { bg: "#4A4A52",  text: "#D0D0D4", border: "#808088" },
  D:  { bg: "#6B4226",  text: "#EADDD4", border: "#A87850" },
  F:  { bg: "#3A1A1A",  text: "#D08080", border: "#802020" },
};

function MasteryGradeBadge({ grade }: { grade: ChampionMasteryGrade }) {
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

function ChampionMasteryPopup({
  player,
  onClose,
}: {
  player: Player;
  onClose: () => void;
}) {
  const role = player.role as Role;

  const masteryList = useMemo(() => {
    const roleChamps = champions.filter((c) => c.roles.includes(role));
    return roleChamps
      .map((c) => ({
        id: c.id,
        name: c.name,
        image: c.image,
        grade: getChampionGrade(player, c.id),
      }))
      .sort((a, b) => {
        const ga = MASTERY_GRADE_ORDER.indexOf(a.grade);
        const gb = MASTERY_GRADE_ORDER.indexOf(b.grade);
        if (ga !== gb) return ga - gb;
        return a.name.localeCompare(b.name);
      });
  }, [player, role]);


  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{
        background: "rgba(11,11,15,0.70)",
        backdropFilter: "blur(6px)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          gap: 20,
          maxWidth: 760,
          width: "calc(100vw - 48px)",
          maxHeight: "calc(100vh - 48px)",
          overflow: "hidden",
          borderRadius: 16,
          background: "var(--bg-surface)",
          padding: "28px 32px 32px",
        }}
      >
        {/* Close X */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          style={{
            position: "absolute",
            top: 16,
            right: 16,
            width: 28,
            height: 28,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            border: "none",
            background: "transparent",
            color: "var(--text-highlight)",
            fontSize: 20,
            fontWeight: 700,
            cursor: "pointer",
            borderRadius: 6,
            transition: "background 0.15s ease",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = "rgba(255,255,255,0.08)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
          }}
        >
          ✕
        </button>

        {/* Player info row */}
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 100,
              height: 120,
              flexShrink: 0,
              overflow: "hidden",
              borderRadius: 8,
              background: "var(--bg-elevated)",
            }}
          >
            <PlayerPortrait
              src={player.image}
              name={player.name}
              initialsSize={30}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "center top",
              }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span
              style={{
                fontSize: 22,
                fontWeight: 700,
                color: "var(--text-primary)",
                lineHeight: 1.2,
              }}
            >
              {player.name}
            </span>

            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.1em",
                color: "var(--text-highlight)",
              }}
            >
              {role.toUpperCase()}
            </span>

            {/* PLAYTEST_1_FIXES §8: trait-urile care definesc jucătorul (în locul stilului vechi). */}
            <PlayerTraitList player={player} size="small" />

            <span title={COMMS_TOOLTIP} style={{ fontSize: 11, color: "var(--text-secondary)", letterSpacing: "0.02em", cursor: "help" }}>
              {formatCommsLine(player).toUpperCase()}
            </span>
          </div>
        </div>

        {/* Champion grid */}
        <div
          className="mastery-scroll"
          style={{
            flex: 1,
            overflowY: "auto",
            display: "grid",
            gridTemplateColumns: "repeat(5, 1fr)",
            gap: 12,
            paddingRight: 4,
          }}
        >
          {masteryList.map((entry) => {
            const colors = GRADE_COLORS[entry.grade];
            const isUnplayable = entry.grade === "F";
            return (
              <div
                key={entry.id}
                className="flex flex-col items-center"
                style={{ gap: 4, position: "relative" }}
              >
                <div
                  style={{
                    position: "relative",
                    width: 80,
                    height: 80,
                    borderRadius: 8,
                    overflow: "hidden",
                    border: `2px solid ${colors.border}`,
                    filter: isUnplayable
                      ? "grayscale(0.7) brightness(0.5)"
                      : "none",
                    transition: "transform 0.15s ease, box-shadow 0.15s ease",
                    cursor: "default",
                  }}
                  onMouseEnter={(e) => {
                    if (!isUnplayable) {
                      e.currentTarget.style.transform = "scale(1.05)";
                      e.currentTarget.style.boxShadow = `0 0 12px ${colors.border}55`;
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = "scale(1)";
                    e.currentTarget.style.boxShadow = "none";
                  }}
                >
                  <MasteryGradeBadge grade={entry.grade} />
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
                  style={{
                    fontSize: 9,
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    color: isUnplayable
                      ? "var(--text-muted)"
                      : "var(--text-secondary)",
                    maxWidth: 84,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    textAlign: "center",
                    textTransform: "uppercase",
                    lineHeight: "12px",
                  }}
                >
                  {entry.name}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ─── Roster-ul în lucru (PLAYTEST_2 A2) ──────────────────────────────────────
// Selecția se ține minte la reîncărcare, în sessionStorage, pe echipă; se șterge la READY.

const ROSTER_DRAFT_KEY = "rift-roster-draft";
const rosterDraftListeners = new Set<() => void>();

function subscribeRosterDraft(listener: () => void) {
  rosterDraftListeners.add(listener);
  return () => void rosterDraftListeners.delete(listener);
}

function readRosterDraft(): string | null {
  try {
    return sessionStorage.getItem(ROSTER_DRAFT_KEY);
  } catch {
    return null;
  }
}

function writeRosterDraft(value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(ROSTER_DRAFT_KEY);
    else sessionStorage.setItem(ROSTER_DRAFT_KEY, value);
  } catch {
    // sessionStorage indisponibil: selecția rămâne doar în pagină.
  }
  rosterDraftListeners.forEach((listener) => listener());
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DraftPage() {
  const router = useRouter();
  const params = useParams<{ region: string; teamSlug: string }>();

  useBackRedirect("/");

  const region    = (params.region ?? "").toLowerCase();
  const teamSlug  = params.teamSlug ?? "";
  const maxBudget = getRegionBudget(region);
  // GAME_SETUP §1: setările din /new-game (fără ele, redirect acolo).
  const setupChoices = useSetupChoices();

  // ── State ──────────────────────────────────────────────────────────────────

  const [isReadyDialogOpen,  setIsReadyDialogOpen]  = useState(false);
  const [hoveredPlayer,      setHoveredPlayer]      = useState<EnrichedPlayer | null>(null);
  const [activeRoleFilters,  setActiveRoleFilters]  = useState<Set<Role>>(new Set());
  const [activeRegionFilter, setActiveRegionFilter] = useState<RegionFilter>("ALL");
  const [sortKey,            setSortKey]            = useState<SortKey>("rosterPoints");
  const [sortDir,            setSortDir]            = useState<SortDir>("desc");
  const [masteryPlayer,      setMasteryPlayer]      = useState<EnrichedPlayer | null>(null);
  // TEAM_FIT_LIVE §4: ascunde jucătorii care ar adăuga un avertisment de Team Fit (oprit implicit)
  const [fitsMyTeam,         setFitsMyTeam]         = useState(false);
  // ROSTER_IMPORTS_AND_INFO §2: „Locals only” ascunde importurile (jucătorul deja ales rămâne mereu).
  const [localsOnly,         setLocalsOnly]         = useState(false);

  // ── Derived ────────────────────────────────────────────────────────────────

  // GAME_SETUP §6: echipa creată vine din formularul din setup (nu e încă în registru: salvarea nu există).
  const isCustomTeam = teamSlug === CUSTOM_TEAM_ID;
  const rawCustomForm = useSyncExternalStore(subscribeCustomTeamSetup, readCustomTeamFormRaw, () => undefined);
  const customForm = useMemo(() => (rawCustomForm === undefined ? undefined : parseCustomTeamForm(rawCustomForm)), [rawCustomForm]);
  const customTeam = useMemo(
    () => (isCustomTeam && customForm && isLeagueRegion(region) ? { ...customForm, region } : null),
    [isCustomTeam, customForm, region],
  );
  useEffect(() => {
    // Fără formular (link direct, tab nou): înapoi la formular.
    if (isCustomTeam && customForm === null) router.replace(`/teams/${region}/create`);
  }, [isCustomTeam, customForm, region, router]);
  const selectedTeam = useMemo(
    () => (isCustomTeam ? (customTeam ? makeCustomTeam(customTeam) : null) : getTeams().find((t) => t.slug === teamSlug) ?? null),
    [isCustomTeam, customTeam, teamSlug],
  );

  // ROSTER_IMPORTS_AND_INFO §1: regiunea de ligă a echipei userului (regula de import se aplică doar ei).
  const leagueRegion = isLeagueRegion(region) ? region : null;

  // LEAGUE_EDITOR §B.1: cu LEAGUE ROSTERS pe Custom, fiecare jucător e în echipa din editorul de ligă.
  const leagueWorld = useLeagueWorld(setupChoices?.leagueRosters === "custom");
  const enrichedPlayers = useMemo<EnrichedPlayer[]>(() => {
    const worldOwner = leagueWorld ? teamOfPlayer(leagueWorld.rosters) : null;
    return getPlayers().map((base) => {
      const p = worldOwner ? { ...base, teamId: worldOwner.get(base.id) ?? "free-agent" } : base;
      return {
        ...p,
        rating:       calcRating(p),
        playerRegion: getPlayerRegion(p),
        isImport:     leagueRegion ? isImportForRegion(p, leagueRegion) : false,
      };
    });
  }, [leagueRegion, leagueWorld]);

  // PLAYTEST_2 A2: selecția vine din sessionStorage (id-uri pe rol, pentru echipa asta).
  const rosterDraftOwner = `${region}/${teamSlug}`;
  const storedRosterDraft = useSyncExternalStore(subscribeRosterDraft, readRosterDraft, () => null);
  const selectedPlayers = useMemo<SelectedPlayers>(() => {
    if (!storedRosterDraft) return {};
    try {
      const parsed = JSON.parse(storedRosterDraft) as { owner?: string; ids?: Partial<Record<Role, string>> };
      if (parsed.owner !== rosterDraftOwner || !parsed.ids) return {};
      const selection: SelectedPlayers = {};
      for (const role of roleOrder) {
        const player = parsed.ids[role] ? enrichedPlayers.find((entry) => entry.id === parsed.ids![role]) : undefined;
        if (player && player.role === role) selection[role] = player;
      }
      return selection;
    } catch {
      return {};
    }
  }, [storedRosterDraft, rosterDraftOwner, enrichedPlayers]);
  const setSelectedPlayers = useCallback(
    (update: (current: SelectedPlayers) => SelectedPlayers) => {
      const next = update(selectedPlayers);
      const ids = Object.fromEntries(roleOrder.flatMap((role) => (next[role] ? [[role, next[role]!.id]] : [])));
      writeRosterDraft(JSON.stringify({ owner: rosterDraftOwner, ids }));
    },
    [selectedPlayers, rosterDraftOwner],
  );

  // §1.5: cel mult MAX_IMPORTS importuri în lineup. Un jucător încape dacă lineup-ul cu el pe rolul lui (înlocuind
  // pe cine e acolo) rămâne în limită; jucătorul deja ales încape mereu.
  const importCount = leagueRegion ? countImports(Object.values(selectedPlayers).filter((p): p is Player => Boolean(p)), leagueRegion) : 0;
  const fitsImportLimit = (player: EnrichedPlayer) => {
    if (!leagueRegion || !player.isImport || selectedPlayers[player.role]?.id === player.id) return true;
    const others = roleOrder.flatMap((r) => (r !== player.role && selectedPlayers[r] ? [selectedPlayers[r]!] : []));
    return countImports(others, leagueRegion) + 1 <= MAX_IMPORTS;
  };

  const displayPlayers = useMemo<EnrichedPlayer[]>(() => {
    let list = enrichedPlayers;

    if (activeRoleFilters.size > 0) {
      list = list.filter((p) => activeRoleFilters.has(p.role));
    }

    if (localsOnly) {
      list = list.filter((p) => !p.isImport || selectedPlayers[p.role]?.id === p.id);
    }

    if (activeRegionFilter !== "ALL") {
      if (activeRegionFilter === "FREE AGENTS") {
        list = list.filter((p) => p.teamId === "free-agent");
      } else {
        const regionKey     = activeRegionFilter.toLowerCase();
        const regionTeamIds = getTeams()
          .filter((t) => t.region === regionKey)
          .map((t) => t.id);
        list = list.filter((p) => regionTeamIds.includes(p.teamId));
      }
    }

    // TEAM_FIT_LIVE §4: „Fits my team” ascunde cine ar adăuga un avertisment; jucătorul deja ales rămâne mereu.
    // ROSTER_IMPORTS_AND_INFO §1.5: ascunde și importurile care nu mai încap.
    if (fitsMyTeam) {
      const roster = rosterIdsOf(selectedPlayers);
      list = list.filter((p) =>
        selectedPlayers[p.role]?.id === p.id ||
        (fitsImportLimit(p) && !previewTeamFitChange(roster, p).added.some((advice) => advice.level === "warning")),
      );
    }

    return [...list].sort((a, b) => {
      const diff = getStatValue(b, sortKey) - getStatValue(a, sortKey);
      return sortDir === "desc" ? diff : -diff;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fitsImportLimit depinde doar de selectedPlayers și leagueRegion
  }, [enrichedPlayers, activeRoleFilters, activeRegionFilter, sortKey, sortDir, fitsMyTeam, localsOnly, selectedPlayers, leagueRegion]);

  const selectedRoleSet = useMemo(
    () => new Set(roleOrder.filter((r) => selectedPlayers[r])),
    [selectedPlayers],
  );

  const usedBudget = useMemo(() => {
    return Object.values(selectedPlayers).reduce((sum, p) => {
      return sum + (p ? p.rosterPoints : 0);
    }, 0);
  }, [selectedPlayers]);

  const leftRp          = maxBudget - usedBudget;
  const allRolesFilled  = roleOrder.every((r) => selectedPlayers[r]);
  const overImportLimit = importCount > MAX_IMPORTS;
  // GAME_SETUP §5: cu Budget Off, RP-ul nu mai blochează READY (importurile da).
  const budgetOn        = setupChoices?.budget !== false;
  const isOverBudget    = budgetOn && leftRp < 0;
  const isReadyDisabled = !allRolesFilled || isOverBudget || overImportLimit;
  const importLimitText = `Import limit reached (${MAX_IMPORTS}/${MAX_IMPORTS}): at least ${5 - MAX_IMPORTS} players must be from ${region.toUpperCase()}`;

  // ── Preview data ───────────────────────────────────────────────────────────

  const previewTeam = hoveredPlayer
    ? getTeams().find((t) => t.id === hoveredPlayer.teamId) ?? null
    : null;

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleSelectPlayer = (player: EnrichedPlayer) => {
    const { role } = player;
    if (selectedPlayers[role]?.id === player.id) {
      setSelectedPlayers((cur) => { const n = { ...cur }; delete n[role]; return n; });
      return;
    }
    if (!fitsImportLimit(player)) return;
    setSelectedPlayers((cur) => ({ ...cur, [role]: player }));
  };

  const handleRemovePlayer = (role: Role) => {
    setSelectedPlayers((cur) => { const n = { ...cur }; delete n[role]; return n; });
  };

  const handleToggleRoleFilter = (role: Role) => {
    setActiveRoleFilters((cur) => {
      const next = new Set(cur);
      if (next.has(role)) next.delete(role); else next.add(role);
      return next;
    });
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortKey(key); setSortDir("desc"); }
  };

  const handleOpenReadyDialog  = () => { if (!isReadyDisabled) setIsReadyDialogOpen(true); };
  const handleCloseReadyDialog = () => setIsReadyDialogOpen(false);

  const selectionIds: Record<Role, string> = {
    top:     selectedPlayers.top?.id     ?? "",
    jungle:  selectedPlayers.jungle?.id  ?? "",
    mid:     selectedPlayers.mid?.id     ?? "",
    adc:     selectedPlayers.adc?.id     ?? "",
    support: selectedPlayers.support?.id ?? "",
  };

  const handleConfirmReady = () => {
    if (!selectedTeam || !setupChoices) return;

    const savePayload = buildDraftSave({
      region,
      teamSlug: selectedTeam.slug,
      selection: selectionIds,
      settings: settingsFromChoices(setupChoices),
      ...(customTeam ? { customTeam } : {}),
      ...(leagueWorld ? { world: leagueWorld } : {}),
      customPlayers: readCustomPlayerLibrary(),
    });

    // STORAGE_SAFETY §1: fără salvare (memoria plină), jocul nu pornește; banner-ul spune de ce.
    if (!safeSetItem("rift-draft-save", JSON.stringify(savePayload))) return;
    // GAME_SETUP §6.1: logo-ul în cheia lui; dacă nu încape, jocul pornește cu badge-ul.
    if (customTeam) {
      writeCustomTeamLogo(readSetupLogo());
      writeSetupLogo(null);
    }
    writeRosterDraft(null);
    writeLeagueWorld(null);
    router.push("/gameplay-dashboard");
  };

  // GAME_SETUP §6.4: cine înlocuiește jucătorii luați de echipa creată („Gen.G: Chovy → Rookie”).
  const replacementLines = (() => {
    if (!isCustomTeam || !allRolesFilled || !isReadyDialogOpen) return [] as string[];
    try {
      return planReplacementsForSelection(selectionIds, leagueWorld ?? undefined).map((move) => {
        const team = getTeams().find((entry) => entry.id === move.teamId);
        const name = (id: string) => getPlayerById(id)?.name ?? id;
        return `${team?.name ?? move.teamId}: ${name(move.departedId)} → ${name(move.replacementId)}`;
      });
    } catch {
      return [];
    }
  })();

  // TEAM_FIT_LIVE §6: sub jucători, avertismentele Team Fit rămase (nu blochează nimic).
  const readyWarnings = computeTeamFit(rosterIdsOf(selectedPlayers)).advice.filter((advice) => advice.level === "warning");
  const readyDescription = [
    ...roleOrder.map((r) => `${r.toUpperCase()}: ${selectedPlayers[r]?.name ?? "-"}`),
    "",
    ...(readyWarnings.length ? readyWarnings.map((advice) => `Team Fit: ${advice.text}`) : ["Team Fit: no issues"]),
    ...(replacementLines.length ? ["", "Signed as replacements:", ...replacementLines] : []),
  ].join("\n");

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      {/* Hide scrollbar globally for this page */}
      <style>{`
        .draft-scroll::-webkit-scrollbar { display: none; }
        .draft-scroll { scrollbar-width: none; -ms-overflow-style: none; }

        .mastery-scroll::-webkit-scrollbar { width: 6px; }
        .mastery-scroll::-webkit-scrollbar-track {
          background: rgba(255,255,255,0.04);
          border-radius: 3px;
        }
        .mastery-scroll::-webkit-scrollbar-thumb {
          background: rgba(255,255,255,0.15);
          border-radius: 3px;
          transition: background 0.2s;
        }
        .mastery-scroll::-webkit-scrollbar-thumb:hover {
          background: rgba(255,255,255,0.28);
        }
        .mastery-scroll {
          scrollbar-width: thin;
          scrollbar-color: rgba(255,255,255,0.15) rgba(255,255,255,0.04);
        }
      `}</style>

      <SetupLayout
        fill
        align="left"
        contentGap={16}
        bottomInset={140} // bara de selecție de jos
        subtitle={<>{region.toUpperCase()} Region — {selectedTeam?.name ?? "<Chosen Team Name>"}</>}
        title="Build Your Roster"
        description={
          <>
            {isCustomTeam ? (
              <>
                Pick one player for each role. When you take a player from another team, that team signs a free
                agent in the same role to replace them.
              </>
            ) : (
              <>
                Pick one player for each role. Selecting a player from another team will swap them
                with the player currently occupying that role.
                <br />
                All other players will remain on their original teams.
              </>
            )}
          </>
        }
      >
        {/* ── Title + Preview + Filters — fixed top section, never scrolls ── */}
        <div style={{ flexShrink: 0 }}>
          {/* ── Preview + Filters — part of fixed top section ──────────── */}
          <div
            style={{
              background:   "var(--bg-primary)",
              borderBottom: "1px solid rgba(255,255,255,0.07)",
            }}
          >
            {/* Player preview */}
            <div
              style={{
                display:      "flex",
                alignItems:   "center",
                gap:          32,
                padding:      "16px 0",
                borderBottom: "1px solid rgba(255,255,255,0.05)",
                // TEAM_FIT_LIVE §3: înălțime fixă, ca tabelul să nu sară când apare preview-ul la hover.
                height:       150,
                overflow:     "hidden",
              }}
            >
              {/* Team logo + name */}
              <div
                style={{
                  display:       "flex",
                  flexDirection: "column",
                  alignItems:    "center",
                  gap:           6,
                  width:         100,
                  flexShrink:    0,
                }}
              >
                {previewTeam?.logo ? (
                  <TeamLogo team={previewTeam} size={44} />
                ) : (
                  <div
                    style={{
                      width:        44,
                      height:       44,
                      borderRadius: "50%",
                      background:   "rgba(255,255,255,0.08)",
                    }}
                  />
                )}
                <span
                  style={{
                    fontSize:   11,
                    color:      "var(--text-secondary)",
                    textAlign:  "center",
                    lineHeight: 1.3,
                  }}
                >
                  {hoveredPlayer
                    ? hoveredPlayer.teamId === "free-agent"
                      ? "Free Agent"
                      : (previewTeam?.name ?? "—")
                    : "—"}
                </span>
              </div>

              {/* Player photo */}
              <div
                style={{
                  width:        100,
                  height:       100,
                  flexShrink:   0,
                  overflow:     "hidden",
                  borderRadius: 6,
                  background:   "rgba(255,255,255,0.04)",
                }}
              >
                {hoveredPlayer && (
                  <PlayerPortrait
                    src={hoveredPlayer.image}
                    name={hoveredPlayer.name}
                    initialsSize={30}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                )}
              </div>

              {/* Player details */}
              {hoveredPlayer ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <span
                    style={{
                      fontSize:   22,
                      fontWeight: 700,
                      color:      "var(--text-primary)",
                      lineHeight: 1.2,
                    }}
                  >
                    {hoveredPlayer.name}
                  </span>

                  <span
                    style={{
                      fontSize:      11,
                      fontWeight:    700,
                      letterSpacing: "0.1em",
                      color:         "var(--text-highlight)",
                      display:       "flex",
                      alignItems:    "center",
                      gap:           8,
                    }}
                  >
                    {hoveredPlayer.role.toUpperCase()}
                    {isCustomPlayerId(hoveredPlayer.id) && <CustomPlayerTag style={{ fontSize: 9 }} />}
                  </span>

                  <span style={{ fontSize: 12, color: "var(--text-secondary)", display: "flex", alignItems: "center", gap: 6 }}>
                    <NationalityFlags codes={hoveredPlayer.nationalities} />
                    Nationality: {hoveredPlayer.nationalities.map(getCountryName).join(" / ")}
                    {leagueRegion && (
                      <span style={{ color: hoveredPlayer.isImport ? "var(--warning)" : "var(--success)" }}>
                        · {hoveredPlayer.isImport ? `Import in ${region.toUpperCase()}` : "Local"}
                      </span>
                    )}
                  </span>

                  {/* PLAYTEST_1_FIXES §8: trait-urile care definesc jucătorul (în locul stilului vechi). */}
                  <div style={{ marginTop: 3 }}>
                    <PlayerTraitList player={hoveredPlayer} size="small" />
                  </div>

                  <span
                    title={COMMS_TOOLTIP}
                    style={{ fontSize: 11, marginTop: 2, cursor: "help", color: COMMS_COLORS[getCommsLevel(hoveredPlayer.advancedProfile.hiddenTraits.communication)] }}
                  >
                    {formatCommsLine(hoveredPlayer)}
                  </span>
                </div>
              ) : (
                <span
                  style={{
                    fontSize:   13,
                    color:      "rgba(255,255,255,0.25)",
                    fontStyle:  "italic",
                  }}
                >
                  Hover over a player to preview
                </span>
              )}

              {/* TEAM_FIT_LIVE §3: „If you pick him”, pe coloană proprie lângă detalii */}
              {hoveredPlayer && (
                <div style={{ marginLeft: 24, paddingLeft: 24, borderLeft: "1px solid rgba(255,255,255,0.06)", maxWidth: 420 }}>
                  <TeamFitPreview change={previewTeamFitChange(rosterIdsOf(selectedPlayers), hoveredPlayer)} removing={selectedPlayers[hoveredPlayer.role]?.id === hoveredPlayer.id} />
                </div>
              )}
            </div>

            {/* Filters row */}
            <div
              style={{
                display:        "flex",
                alignItems:     "center",
                justifyContent: "space-between",
                padding:        "10px 0",
                gap:            16,
              }}
            >
              {/* Role filters — multi-select; click active role to deselect */}
              <div style={{ display: "flex", gap: 6 }}>
                {roleOrder.map((role) => {
                  const active = activeRoleFilters.has(role);
                  return (
                    <button
                      key={role}
                      onClick={() => handleToggleRoleFilter(role)}
                      style={{
                        padding:       "5px 12px",
                        borderRadius:  4,
                        border:        `1px solid ${active ? "var(--text-highlight)" : "rgba(255,255,255,0.18)"}`,
                        background:    active ? "rgba(180,140,60,0.12)" : "transparent",
                        color:         active ? "var(--text-highlight)" : "var(--text-secondary)",
                        cursor:        "pointer",
                        fontSize:      11,
                        fontWeight:    700,
                        letterSpacing: "0.07em",
                        transition:    "all 0.12s",
                      }}
                    >
                      {ROLE_LABELS[role]}
                    </button>
                  );
                })}
              </div>

              {/* Region filters — single select; plus „Fits my team” (TEAM_FIT_LIVE §4) */}
              <div style={{ display: "flex", gap: 6 }}>
                {leagueRegion && (
                  <button
                    type="button"
                    onClick={() => setLocalsOnly((value) => !value)}
                    aria-pressed={localsOnly}
                    title={`Hide players who would be imports in ${region.toUpperCase()}`}
                    style={{
                      padding:       "5px 14px",
                      borderRadius:  4,
                      border:        `1px solid ${localsOnly ? "var(--text-highlight)" : "rgba(255,255,255,0.18)"}`,
                      background:    localsOnly ? "rgba(180,140,60,0.12)" : "transparent",
                      color:         localsOnly ? "var(--text-highlight)" : "var(--text-secondary)",
                      cursor:        "pointer",
                      fontSize:      11,
                      fontWeight:    700,
                      letterSpacing: "0.07em",
                    }}
                  >
                    LOCALS ONLY
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFitsMyTeam((value) => !value)}
                  aria-pressed={fitsMyTeam}
                  title="Hide players who would add a Team Fit warning"
                  style={{
                    padding:       "5px 14px",
                    borderRadius:  4,
                    border:        `1px solid ${fitsMyTeam ? "var(--text-highlight)" : "rgba(255,255,255,0.18)"}`,
                    background:    fitsMyTeam ? "rgba(180,140,60,0.12)" : "transparent",
                    color:         fitsMyTeam ? "var(--text-highlight)" : "var(--text-secondary)",
                    cursor:        "pointer",
                    fontSize:      11,
                    fontWeight:    700,
                    letterSpacing: "0.07em",
                    marginRight:   10,
                  }}
                >
                  FITS MY TEAM
                </button>
                {REGION_FILTER_OPTIONS.map((r) => {
                  const active = activeRegionFilter === r;
                  return (
                    <button
                      key={r}
                      onClick={() => setActiveRegionFilter(r)}
                      style={{
                        padding:       "5px 14px",
                        borderRadius:  4,
                        border:        `1px solid ${active ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.18)"}`,
                        background:    active ? "rgba(255,255,255,0.1)" : "transparent",
                        color:         active ? "var(--text-primary)" : "var(--text-secondary)",
                        cursor:        "pointer",
                        fontSize:      11,
                        fontWeight:    700,
                        letterSpacing: "0.07em",
                        transition:    "all 0.12s",
                      }}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>{/* end preview+filters */}

          {/* ── Table header — lives in fixed section, never scrolls ──────── */}
          <table
            style={{
              width:          "100%",
              borderCollapse: "collapse",
              tableLayout:    "fixed",
              borderBottom:   "1px solid rgba(255,255,255,0.09)",
            }}
          >
            <colgroup>
              {/* LEAGUE_EDITOR §C.3: NAME +2% (IMPORT și CUSTOM pe același rând), TRAITS −2%. */}
              <col style={{ width: "16%" }} />
              <col style={{ width: "4%"  }} />
              <col style={{ width: "7%"  }} />
              {TABLE_COLUMNS.map((c) => (
                <col key={c.key} style={{ width: `${STAT_COLUMN_WIDTH[c.key] ?? 54 / TABLE_COLUMNS.length}%` }} />
              ))}
              <col style={{ width: "14%" }} />
              <col style={{ width: "5%" }} />
            </colgroup>
            <thead>
              <tr>
                <th style={thStyle}>NAME</th>
                <th style={thStyle} title="Nationality">NAT</th>
                <th style={thStyle}>POSITION</th>
                {TABLE_COLUMNS.map(({ key, label, title, tip }) => {
                  const isActive = sortKey === key;
                  return (
                    <th
                      key={key}
                      onClick={() => handleSort(key)}
                      title={title}
                      style={{
                        ...thStyle,
                        // TEAM_FIT_LIVE §4: cu COMMS și TRAITS coloanele sunt mai înguste; antetul poate trece pe 2 rânduri.
                        whiteSpace: "normal",
                        lineHeight: 1.25,
                        cursor:     "pointer",
                        color:      isActive
                          ? "var(--text-highlight)"
                          : "var(--text-tertiary, rgba(255,255,255,0.35))",
                        userSelect: "none",
                      }}
                    >
                      {label}
                      {/* ONBOARDING §2: explicația din glosar (fără să sorteze coloana). */}
                      {tip && <InfoTip term={tip} size={11} stopClick style={{ marginLeft: 3 }} />}
                      <span style={{ marginLeft: 4, opacity: isActive ? 1 : 0 }}>
                        {sortDir === "desc" ? "↓" : "↑"}
                      </span>
                    </th>
                  );
                })}
                <th style={thStyle}>TRAITS <InfoTip term="traits" size={11} style={{ marginLeft: 3 }} /></th>
                <th style={{ ...thStyle, textAlign: "center" }}>POOL</th>
              </tr>
            </thead>
          </table>

        </div>{/* end fixed top section */}

        {/* ── Scroll container — only tbody scrolls ─────────────────────── */}
        <div
          className="draft-scroll"
          style={{ flex: 1, overflowY: "auto" }}
          data-coach="player-table"
        >
          <table
            style={{
              width:          "100%",
              borderCollapse: "collapse",
              tableLayout:    "fixed",
            }}
          >
            <colgroup>
              {/* LEAGUE_EDITOR §C.3: NAME +2% (IMPORT și CUSTOM pe același rând), TRAITS −2%. */}
              <col style={{ width: "16%" }} />
              <col style={{ width: "4%"  }} />
              <col style={{ width: "7%"  }} />
              {TABLE_COLUMNS.map((c) => (
                <col key={c.key} style={{ width: `${STAT_COLUMN_WIDTH[c.key] ?? 54 / TABLE_COLUMNS.length}%` }} />
              ))}
              <col style={{ width: "14%" }} />
              <col style={{ width: "5%" }} />
            </colgroup>

            <tbody>
              {displayPlayers.map((player) => {
                const isSelected     = selectedPlayers[player.role]?.id === player.id;
                const isRoleOccupied = !isSelected && selectedRoleSet.has(player.role);
                const isHovered      = hoveredPlayer?.id === player.id;
                // ROSTER_IMPORTS_AND_INFO §1.5: al treilea import nu se poate selecta (rândul estompat, cu motivul).
                const isImportBlocked = !isSelected && !isRoleOccupied && !fitsImportLimit(player);
                const isDisabled      = isRoleOccupied || isImportBlocked;

                const rowBg = isSelected
                  ? "rgba(180,140,60,0.13)"
                  : isHovered
                    ? "rgba(255,255,255,0.05)"
                    : "transparent";

                return (
                  <tr
                    key={player.id}
                    onClick={() => !isDisabled && handleSelectPlayer(player)}
                    onMouseEnter={() => setHoveredPlayer(player)}
                    onMouseLeave={() => setHoveredPlayer(null)}
                    title={isImportBlocked ? importLimitText : undefined}
                    style={{
                      cursor:       isDisabled ? "not-allowed" : "pointer",
                      background:   rowBg,
                      opacity:      isDisabled ? 0.35 : 1,
                      borderBottom: "1px solid rgba(255,255,255,0.04)",
                      transition:   "background 0.08s, opacity 0.08s",
                    }}
                  >
                    <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {player.name}
                      {player.isImport && <ImportBadge />}
                      {isCustomPlayerId(player.id) && <CustomPlayerTag style={{ marginLeft: 4, padding: "1px 3px", letterSpacing: "0.02em" }} />}
                    </td>
                    <td style={tdStyle}>
                      <NationalityFlags codes={player.nationalities} />
                    </td>

                    <td
                      style={{
                        ...tdStyle,
                        color:         "var(--text-highlight)",
                        fontWeight:    700,
                        fontSize:      11,
                        letterSpacing: "0.07em",
                      }}
                    >
                      {player.role.toUpperCase()}
                    </td>

                    <td style={tdStyle}>{player.rosterPoints}</td>

                    <td style={tdStyle}>{player.rating}</td>
                    <td style={tdStyle}>{player.stats.mec}</td>
                    <td style={tdStyle}>{player.stats.mac}</td>
                    {/* TEAM_FIT_LIVE §4: comunicarea ca nivel, colorată */}
                    <td style={{ ...tdStyle, fontSize: 11, fontWeight: 700, color: COMMS_COLORS[getCommsLevel(player.advancedProfile.hiddenTraits.communication)] }}>
                      {getCommsLevel(player.advancedProfile.hiddenTraits.communication)}
                    </td>
                    <td style={tdStyle}>{player.stats.tfg}</td>
                    <td style={tdStyle}>{player.stats.clt}</td>
                    <td style={tdStyle}>{player.stats.con}</td>
                    <td style={tdStyle}>{player.stats.iq}</td>

                    {/* TEAM_FIT_LIVE §4: trait-urile active (chip-uri, descrierea în tooltip) */}
                    <td style={{ ...tdStyle, padding: "6px 8px" }}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                        {(player.traits ?? []).filter(isActiveTrait).slice(0, 3).map((trait) => (
                          <TraitChip key={trait.id} trait={trait} size="small" />
                        ))}
                      </div>
                    </td>

                    {/* Champion pool — chevron opens mastery popup */}
                    <td style={{ ...tdStyle, textAlign: "center", padding: "8px 4px" }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMasteryPlayer(player);
                        }}
                        aria-label={`See ${player.name}'s champion pool`}
                        style={{
                          display:        "inline-flex",
                          alignItems:     "center",
                          justifyContent: "center",
                          width:          24,
                          height:         24,
                          padding:        0,
                          border:         "none",
                          background:     "transparent",
                          cursor:         "pointer",
                          color:          "#10E4F9",
                          transition:     "transform 0.15s ease, filter 0.15s ease",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = "scale(1.12)";
                          e.currentTarget.style.filter = "drop-shadow(0 0 4px rgba(16,228,249,0.6))";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = "scale(1)";
                          e.currentTarget.style.filter = "none";
                        }}
                      >
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                          <path d="M11 9L14 12L11 15" stroke="#10E4F9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                          <path d="M12 3C19.2 3 21 4.8 21 12C21 19.2 19.2 21 12 21C4.8 21 3 19.2 3 12C3 4.8 4.8 3 12 3Z" stroke="#10E4F9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

        </div>
      </SetupLayout>

      {/* ── Sticky bottom: Player selection bar ───────────────────────────── */}
      {/* ONBOARDING §3, sfatul 2 */}
      <CoachMarks tip="build-roster" />
      <PlayerSelectionBar
        selectedPlayers={selectedPlayers}
        leftRp={leftRp}
        isOverBudget={isOverBudget}
        usedRp={budgetOn ? null : usedBudget}
        importCount={leagueRegion ? importCount : null}
        maxImports={MAX_IMPORTS}
        blockedReason={overImportLimit ? `Too many imports (${importCount}/${MAX_IMPORTS}): at least ${5 - MAX_IMPORTS} players must be from ${region.toUpperCase()}` : null}
        onRemovePlayer={handleRemovePlayer}
        onReady={handleOpenReadyDialog}
      />

      <Dialog
        open={isReadyDialogOpen}
        onClose={handleCloseReadyDialog}
        title="Ready to start?"
        description={readyDescription}
        secondaryLabel="Back"
        onSecondaryAction={handleCloseReadyDialog}
        primaryLabel="Ready"
        onPrimaryAction={handleConfirmReady}
      />

      {masteryPlayer && (
        <ChampionMasteryPopup
          player={masteryPlayer}
          onClose={() => setMasteryPlayer(null)}
        />
      )}
    </>
  );
}

// ─── Style helpers ────────────────────────────────────────────────────────────

const thStyle: React.CSSProperties = {
  padding:       "8px 16px",
  textAlign:     "left",
  fontSize:      10,
  fontWeight:    700,
  letterSpacing: "0.09em",
  color:         "var(--text-tertiary, rgba(255,255,255,0.35))",
  whiteSpace:    "nowrap",
  background:    "var(--bg-primary)",
};

const tdStyle: React.CSSProperties = {
  padding:  "8px 16px",
  fontSize: 13,
  color:    "var(--text-primary)",
};