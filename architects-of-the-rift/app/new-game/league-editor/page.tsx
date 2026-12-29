"use client";

import CoachMarks from "@/components/ui/CoachMarks";
import InfoTip from "@/components/ui/InfoTip";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import SetupLayout from "@/components/ui/SetupLayout";
import TeamLogo from "@/components/ui/TeamLogo";
import NationalityFlags from "@/components/ui/NationalityFlags";
import useSetupChoices from "@/app/hooks/useSetupChoices";
import useLeagueWorld from "@/app/hooks/useLeagueWorld";
import { teams } from "@/app/data/teams";
import { getPlayerById } from "@/app/data/playerRegistry";
import { LEAGUE_REGIONS, MAX_IMPORTS, getCountryName, isImportForRegion, isLeagueRegion, type LeagueRegion } from "@/app/data/regions";
import { calculateOverall } from "@/app/utils/playerUtils";
import {
  ROLE_ORDER,
  movePlayer,
  resetAll,
  resetTeam,
  teamImportCount,
  teamOfPlayer,
  teamsOverImportLimit,
  writeLeagueWorld,
  type LeagueWorld,
} from "@/app/utils/leagueEditor";
import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import type { Team } from "@/app/types/team";

// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §B.2 — rosterele tuturor echipelor, înainte de sezon. Mutările se fac prin click:
// alegi un jucător (titular sau agent liber), apoi ținta de pe același rol. Doar limita de importuri se verifică.

const ROLE_LABELS: Record<Role, string> = { top: "TOP", jungle: "JGL", mid: "MID", adc: "ADC", support: "SUP" };
const ALL_NATIONS = "ALL";

const ovr = (player: Player) => calculateOverall(player.stats);

function Tag({ label, color, title }: { label: string; color: string; title?: string }) {
  return (
    <span
      title={title}
      style={{
        padding: "1px 5px", borderRadius: 3, fontSize: 8, fontWeight: 800, letterSpacing: "0.08em", whiteSpace: "nowrap",
        color, border: `1px solid color-mix(in srgb, ${color} 45%, transparent)`,
      }}
    >
      {label}
    </span>
  );
}

const isCustomPlayer = (player: Player) => player.id.startsWith("custom-");

type RowState = "idle" | "selected" | "target" | "dimmed";

function PlayerRow({
  role,
  player,
  region,
  state,
  onClick,
}: {
  role: Role;
  player: Player | undefined;
  region: LeagueRegion | null;
  state: RowState;
  onClick: () => void;
}) {
  const imported = Boolean(player && region && isImportForRegion(player, region));
  return (
    <button
      type="button"
      onClick={onClick}
      data-slot={role}
      data-player={player?.id}
      className="flex w-full items-center gap-[8px] rounded-[6px] px-[8px] py-[5px] text-left transition-colors"
      style={{
        background:
          state === "selected"
            ? "color-mix(in srgb, var(--primary) 22%, var(--bg-surface))"
            : state === "target"
              ? "color-mix(in srgb, var(--primary) 8%, var(--bg-surface))"
              : "var(--bg-surface)",
        outline: state === "selected" ? "1px solid var(--primary)" : state === "target" ? "1px dashed var(--primary)" : "none",
        opacity: state === "dimmed" ? 0.45 : 1,
      }}
    >
      <span className="label w-[30px] shrink-0" style={{ color: "var(--text-muted)", fontSize: 10 }}>
        {ROLE_LABELS[role]}
      </span>
      {player ? <NationalityFlags codes={player.nationalities} /> : null}
      <span className="body-small min-w-0 flex-1 truncate" style={{ color: "var(--text-primary)" }}>
        {player?.name ?? "—"}
      </span>
      {imported && <Tag label="IMPORT" color="var(--warning)" title={`Import in ${region?.toUpperCase()}`} />}
      {player && isCustomPlayer(player) && <Tag label="CUSTOM" color="var(--primary)" title="Created in Player Creator" />}
      {player && (
        <span className="body-small w-[22px] shrink-0 text-right" style={{ color: "var(--text-secondary)" }}>
          {ovr(player)}
        </span>
      )}
    </button>
  );
}

function TeamEditorCard({
  team,
  world,
  rowState,
  onSlot,
  onReset,
}: {
  team: Team;
  world: LeagueWorld;
  rowState: (playerId: string | undefined, slot: { teamId: string; role: Role } | null) => RowState;
  onSlot: (teamId: string, role: Role) => void;
  onReset: () => void;
}) {
  const region = isLeagueRegion(team.region) ? team.region : null;
  const imports = teamImportCount(world.rosters, team.id);
  const over = imports > MAX_IMPORTS;
  return (
    <div
      data-editor-team={team.id}
      data-over-limit={over || undefined}
      className="flex flex-col gap-[6px] rounded-[10px] p-[10px]"
      style={{
        background: over ? "color-mix(in srgb, var(--danger) 10%, var(--bg-elevated))" : "var(--bg-elevated)",
        border: `1px solid ${over ? "var(--danger)" : "var(--border-default)"}`,
      }}
    >
      <div className="flex items-center gap-[8px]">
        <TeamLogo team={team} size={24} />
        <span className="label min-w-0 flex-1 truncate" style={{ color: "var(--text-primary)", letterSpacing: "0.04em" }}>
          {team.name}
        </span>
        <span
          className="label shrink-0"
          title={over ? `Too many imports: at most ${MAX_IMPORTS}` : "Imports in the lineup"}
          style={{ fontSize: 10, color: over ? "var(--danger)" : "var(--text-muted)" }}
        >
          IMP {imports}/{MAX_IMPORTS}
        </span>
        <button
          type="button"
          onClick={onReset}
          className="label shrink-0 rounded-[4px] px-[6px] py-[2px]"
          title="Restore this team's real roster"
          style={{ fontSize: 9, color: "var(--text-secondary)", border: "1px solid var(--border-default)" }}
        >
          RESET TEAM
        </button>
      </div>
      <div className="flex flex-col gap-[3px]">
        {ROLE_ORDER.map((role) => {
          const playerId = world.rosters[team.id]?.[role];
          return (
            <PlayerRow
              key={role}
              role={role}
              player={getPlayerById(playerId)}
              region={region}
              state={rowState(playerId, { teamId: team.id, role })}
              onClick={() => onSlot(team.id, role)}
            />
          );
        })}
      </div>
    </div>
  );
}

export default function LeagueEditorPage() {
  const router = useRouter();
  const setupChoices = useSetupChoices(); // fără setări → /new-game
  const enabled = setupChoices?.leagueRosters === "custom";
  const world = useLeagueWorld(enabled);

  const [activeRegion, setActiveRegion] = useState<LeagueRegion>("lck");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<Role | null>(null);
  const [nationFilter, setNationFilter] = useState<string>(ALL_NATIONS);

  useEffect(() => {
    // Editorul există doar cu LEAGUE ROSTERS = Custom (link direct cu Real: mai departe, la regiune).
    if (setupChoices && !enabled) router.replace("/select-region");
  }, [setupChoices, enabled, router]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const owner = useMemo(() => (world ? teamOfPlayer(world.rosters) : new Map<string, string>()), [world]);
  const overLimit = useMemo(() => (world ? teamsOverImportLimit(world) : []), [world]);
  const selected = getPlayerById(selectedId ?? undefined);

  const freeAgents = useMemo(() => {
    if (!world) return [];
    return world.freeAgentIds
      .map((id) => getPlayerById(id))
      .filter((p): p is Player => Boolean(p))
      .filter((p) => !roleFilter || p.role === roleFilter)
      .filter((p) => nationFilter === ALL_NATIONS || p.nationalities.includes(nationFilter))
      .sort((a, b) => ovr(b) - ovr(a) || a.name.localeCompare(b.name));
  }, [world, roleFilter, nationFilter]);

  const nations = useMemo(() => {
    if (!world) return [];
    const codes = new Set(world.freeAgentIds.flatMap((id) => getPlayerById(id)?.nationalities ?? []));
    return [...codes].sort((a, b) => getCountryName(a).localeCompare(getCountryName(b)));
  }, [world]);

  if (!world) return null;

  const apply = (next: LeagueWorld) => {
    if (next !== world) writeLeagueWorld(next);
  };

  /** Click pe un slot de echipă: alege titularul, sau mută jucătorul ales acolo (același rol). */
  const handleSlot = (teamId: string, role: Role) => {
    const occupant = world.rosters[teamId]?.[role];
    if (!selected) {
      if (occupant) setSelectedId(occupant);
      return;
    }
    if (selected.id === occupant) {
      setSelectedId(null);
      return;
    }
    if (selected.role !== role) {
      if (occupant) setSelectedId(occupant); // alt rol: schimbi alegerea
      return;
    }
    apply(movePlayer(world, selected.id, { teamId, role }));
    setSelectedId(null);
  };

  /** Click pe un agent liber: îl alege, sau (cu un titular ales, același rol) îl aduce în locul titularului. */
  const handleFreeAgent = (player: Player) => {
    if (selected?.id === player.id) {
      setSelectedId(null);
      return;
    }
    const selectedTeam = selected ? owner.get(selected.id) : undefined;
    if (selected && selectedTeam && selected.role === player.role) {
      apply(movePlayer(world, player.id, { teamId: selectedTeam, role: player.role }));
      setSelectedId(null);
      return;
    }
    setSelectedId(player.id);
  };

  const rowState = (playerId: string | undefined, slot: { teamId: string; role: Role } | null): RowState => {
    if (!selected) return "idle";
    if (playerId && playerId === selected.id) return "selected";
    const role = slot?.role ?? getPlayerById(playerId)?.role;
    if (role !== selected.role) return "dimmed";
    // Un agent liber e țintă doar pentru un titular ales; un slot de echipă, pentru oricine (altă echipă sau agent liber).
    if (!slot) return owner.has(selected.id) ? "target" : "dimmed";
    return owner.get(selected.id) === slot.teamId ? "dimmed" : "target";
  };

  const regionTeams = teams.filter((team) => team.region === activeRegion).sort((a, b) => a.sortOrder - b.sortOrder);
  const overByRegion = (region: LeagueRegion) => overLimit.filter((id) => teams.find((t) => t.id === id)?.region === region).length;
  const blockedTeams = overLimit.map((id) => teams.find((t) => t.id === id)?.name ?? id);
  const blockedReason = blockedTeams.length
    ? `Too many imports (more than ${MAX_IMPORTS}): ${blockedTeams.join(", ")}`
    : null;

  const handleContinue = () => {
    if (blockedReason) return;
    router.push("/select-region");
  };

  return (
    <SetupLayout onBack={() => router.push("/new-game")} title="League Editor" contentGap={16} bottomInset={16} fill>
      <CoachMarks tip="league-editor" />
      <div className="flex min-h-0 flex-1 flex-col gap-[12px]" data-league-editor>
        {/* Tab-urile, contorul și butoanele */}
        <div className="flex items-center gap-[16px]">
          <div className="flex gap-[4px] rounded-[8px] p-[3px]" style={{ background: "var(--bg-elevated)" }} role="tablist">
            {LEAGUE_REGIONS.map((region) => {
              const active = region === activeRegion;
              const bad = overByRegion(region);
              return (
                <button
                  key={region}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveRegion(region)}
                  className="label flex items-center gap-[6px] rounded-[6px] px-[16px] py-[6px]"
                  style={{
                    letterSpacing: "0.08em",
                    background: active ? "var(--primary)" : "transparent",
                    color: active ? "#000" : "var(--text-secondary)",
                  }}
                >
                  {region.toUpperCase()}
                  {bad > 0 && <span style={{ width: 6, height: 6, borderRadius: 3, background: "var(--danger)" }} title={`${bad} team(s) over the import limit`} />}
                </button>
              );
            })}
          </div>
          <p className="body-small flex-1" style={{ color: "var(--text-secondary)" }}>
            {selected
              ? `${selected.name} selected: pick a ${ROLE_LABELS[selected.role]} slot to move them. Esc cancels.`
              : "Pick a player, then the slot to move them to. Players on the same role swap places."}{" "}
            <InfoTip term="league-rosters" size={11} />
          </p>
          <span className="label" style={{ color: "var(--text-muted)", letterSpacing: "0.08em" }} data-move-count>
            {world.moves} {world.moves === 1 ? "MOVE" : "MOVES"}
          </span>
          <Button variant="secondary" onClick={() => apply(resetAll())} disabled={world.moves === 0}>
            RESET ALL
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 gap-[16px]">
          {/* Echipele regiunii */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-[4px]">
            <div className="grid gap-[10px]" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }} data-coach="editor-teams">
              {regionTeams.map((team) => (
                <TeamEditorCard
                  key={team.id}
                  team={team}
                  world={world}
                  rowState={rowState}
                  onSlot={handleSlot}
                  onReset={() => apply(resetTeam(world, team.id))}
                />
              ))}
            </div>
          </div>

          {/* Agenții liberi */}
          <aside
            className="flex min-h-0 w-[320px] shrink-0 flex-col gap-[8px] rounded-[10px] p-[10px]"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-default)" }}
            data-free-agents
            data-coach="editor-free-agents"
          >
            <div className="flex items-baseline justify-between">
              <span className="label" style={{ color: "var(--text-primary)", letterSpacing: "0.08em" }}>FREE AGENTS</span>
              <span className="body-small" style={{ color: "var(--text-muted)" }}>{freeAgents.length}</span>
            </div>
            <div className="flex flex-wrap gap-[4px]">
              {[null, ...ROLE_ORDER].map((role) => (
                <button
                  key={role ?? "all"}
                  type="button"
                  onClick={() => setRoleFilter(role)}
                  className="label rounded-[4px] px-[8px] py-[3px]"
                  style={{
                    fontSize: 10,
                    background: roleFilter === role ? "var(--primary)" : "var(--bg-surface)",
                    color: roleFilter === role ? "#000" : "var(--text-secondary)",
                  }}
                >
                  {role ? ROLE_LABELS[role] : "ALL"}
                </button>
              ))}
            </div>
            <select
              value={nationFilter}
              onChange={(event) => setNationFilter(event.target.value)}
              className="body-small rounded-[6px] px-[8px] py-[4px]"
              style={{ background: "var(--bg-surface)", color: "var(--text-primary)", border: "1px solid var(--border-default)" }}
              aria-label="Nationality"
            >
              <option value={ALL_NATIONS}>All nationalities</option>
              {nations.map((code) => (
                <option key={code} value={code}>
                  {getCountryName(code)}
                </option>
              ))}
            </select>
            <div className="flex min-h-0 flex-1 flex-col gap-[3px] overflow-y-auto">
              {freeAgents.map((player) => (
                <PlayerRow
                  key={player.id}
                  role={player.role}
                  player={player}
                  region={null}
                  state={rowState(player.id, null)}
                  onClick={() => handleFreeAgent(player)}
                />
              ))}
            </div>
          </aside>
        </div>

        <div className="flex items-center justify-end gap-[16px]">
          <p className="body-small" style={{ color: blockedReason ? "var(--danger)" : "var(--text-muted)" }} data-blocked-reason={blockedReason ? true : undefined}>
            {blockedReason ?? "Rosters are locked when the season starts."}
          </p>
          <Button onClick={handleContinue} disabled={Boolean(blockedReason)} className="w-[200px]">
            CONTINUE
          </Button>
        </div>
      </div>
    </SetupLayout>
  );
}
