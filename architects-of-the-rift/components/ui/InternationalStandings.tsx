"use client";

// INTERNATIONALS §5.2 — coloana din dreapta în modul turneu, în locul „Region Standings”: grupele (First Stand,
// Play-In-ul MSI) ca tabele mici, tabelul Swiss (calificatele cu verde, eliminatele cu gri) și bracket-ul (meciurile
// jucate și cele ale rundei curente). Etapa curentă e prima; cea de dinainte rămâne dedesubt.

import TeamLogo from "@/components/ui/TeamLogo";
import TeamRosterLink from "@/components/ui/TeamRosterLink";
import { RegionTag } from "@/components/ui/SeriesSchedule";
import { teams } from "@/app/data/teams";
import { INTERNATIONAL_FORMATS, type InternationalPhase } from "@/app/data/internationalFormats";
import type { InternationalSeries, InternationalView } from "@/app/utils/internationalBracket";
import type { InternationalState } from "@/app/utils/internationalBracket";
import type { SeriesState } from "@/app/utils/leagueBracket";

const teamsBySlug = new Map(teams.map((team) => [team.slug, team]));

type Props = {
  state: InternationalState;
  view: InternationalView;
  seriesState: SeriesState;
  controlledTeamSlug: string;
};

export default function InternationalStandings({ title, ...props }: Props & {
  /** SPIRIT_VOLATILITY, anexa: „MSI 2027 Standings” deasupra etapelor, în stilul lui „Region Standings”. */
  title: string;
}) {
  const { state, view, seriesState, controlledTeamSlug } = props;
  const phases = INTERNATIONAL_FORMATS[state.id].phases;
  const currentIndex = view.currentPhase ? phases.findIndex((phase) => phase.key === view.currentPhase) : phases.length - 1;
  // Etapa curentă sus, apoi cele de dinainte (cea mai recentă prima).
  const shown = phases.slice(0, currentIndex + 1).reverse();

  return (
    <aside
      className="w-[240px] shrink-0 max-h-[calc(100vh-32px)] overflow-y-auto no-scrollbar rounded-[24px] border bg-[var(--bg-elevated)] p-[16px] shadow-[0_8px_8px_rgba(0,0,0,0.25)]"
      style={{ borderColor: "var(--border-strong)" }}
      data-international-standings
    >
      <div className="flex flex-col gap-[16px]">
        <div className="flex flex-col gap-[12px]">
          {/* Pe un rând: „Standings” ca etichetă mică deasupra, numele turneului ca titlu (ca la antetul paginilor). */}
          <div className="flex flex-col gap-[4px]">
            <p className="body-small text-[var(--text-secondary)]">Standings</p>
            <h2 className="h2 whitespace-nowrap text-[var(--text-primary)]" data-international-standings-title>{title}</h2>
          </div>
          <div className="h-px self-stretch" style={{ backgroundColor: "var(--border-default)" }} />
        </div>
        {shown.map((phase, index) => (
          <div key={phase.key} className="flex flex-col gap-[12px]">
            {index > 0 && <div className="h-px self-stretch" style={{ backgroundColor: "var(--border-strong)" }} />}
            <PhasePanel phase={phase.key} state={state} view={view} seriesState={seriesState} controlledTeamSlug={controlledTeamSlug} />
          </div>
        ))}
      </div>
    </aside>
  );
}

function PhasePanel({ phase, state, view, seriesState, controlledTeamSlug }: Props & { phase: InternationalPhase }) {
  if (phase === "groups" || phase === "play-in") {
    return (
      <>
        <h2 className="h2 text-[var(--text-primary)]">{phase === "groups" ? "Groups" : "Play-In"}</h2>
        {view.groupTables.map((group) => (
          <div key={group.name} className="flex flex-col gap-[6px]" data-group-table={group.name}>
            {phase === "groups" && <p className="label text-[var(--text-secondary)]">Group {group.name}</p>}
            {group.rows.map((row, index) => (
              <TeamRow
                key={row.slug}
                rank={row.place ?? index + 1}
                slug={row.slug}
                region={regionOf(state, row.slug)}
                record={`${row.wins}-${row.losses}`}
                detail={`${row.gameWins}-${row.gameLosses}`}
                status={row.place === null ? "alive" : row.place <= 2 ? "advanced" : "eliminated"}
                isUser={row.slug === controlledTeamSlug}
              />
            ))}
          </div>
        ))}
      </>
    );
  }
  if (phase === "swiss") {
    return (
      <>
        <h2 className="h2 text-[var(--text-primary)]">Swiss Stage</h2>
        <div className="flex flex-col gap-[4px]" data-swiss-table>
          {(view.swissTable ?? []).map((row, index) => (
            <TeamRow
              key={row.slug}
              rank={index + 1}
              slug={row.slug}
              region={regionOf(state, row.slug)}
              record={`${row.wins}-${row.losses}`}
              status={row.status}
              isUser={row.slug === controlledTeamSlug}
            />
          ))}
        </div>
      </>
    );
  }
  // Knockout / Bracket Stage: meciurile pe runde (doar cele cu echipele cunoscute).
  const series = view.series.filter((entry) => entry.phase === phase);
  const rounds = [...new Set(series.map((entry) => entry.round))].sort((a, b) => a - b);
  return (
    <>
      <h2 className="h2 text-[var(--text-primary)]">{phase === "bracket" ? "Bracket Stage" : "Knockout"}</h2>
      {series.length === 0 && <p className="body-small text-[var(--text-secondary)]">Waiting for the previous stage.</p>}
      {rounds.map((round) => (
        <div key={round} className="flex flex-col gap-[4px]">
          <p className="label text-[var(--text-secondary)]">{roundTitle(series.filter((entry) => entry.round === round))}</p>
          {series
            .filter((entry) => entry.round === round)
            .map((entry) => (
              <BracketLine key={entry.id} series={entry} seriesState={seriesState} controlledTeamSlug={controlledTeamSlug} />
            ))}
        </div>
      ))}
    </>
  );
}

/** Titlul unei runde de bracket: eticheta comună („Quarterfinal” → „Quarterfinals”) sau toate etichetele rundei. */
function roundTitle(series: InternationalSeries[]): string {
  const labels = [...new Set(series.map((entry) => entry.stageLabel))];
  if (labels.length === 1 && series.length > 1 && /final$/i.test(labels[0])) return `${labels[0]}s`;
  return labels.join(" & ");
}

function regionOf(state: InternationalState, slug: string): string {
  return state.teams.find((team) => team.slug === slug)?.region.toUpperCase() ?? "";
}

function TeamRow({
  rank,
  slug,
  region,
  record,
  detail,
  status,
  isUser,
}: {
  rank: number;
  slug: string;
  region: string;
  record: string;
  detail?: string;
  status: "alive" | "advanced" | "eliminated";
  isUser: boolean;
}) {
  const team = teamsBySlug.get(slug);
  if (!team) return null;
  return (
    <div
      className="flex items-center gap-[8px]"
      data-status={status}
      style={{
        padding: "4px 6px",
        borderRadius: 8,
        opacity: status === "eliminated" ? 0.45 : 1,
        background: isUser ? "color-mix(in srgb, var(--text-highlight) 8%, transparent)" : "transparent",
      }}
    >
      <span className="label w-[16px] shrink-0 text-[var(--text-secondary)]">{rank}</span>
      <TeamRosterLink slug={team.slug} title={`Open ${team.name} roster`} className="flex min-w-0 flex-1 items-center gap-[8px]">
        <TeamLogo team={team} size={20} />
        <span className="label min-w-0 flex-1 truncate text-[var(--text-primary)]">{team.abbreviation}</span>
      </TeamRosterLink>
      <RegionTag region={region} />
      <div className="shrink-0 text-right" style={{ minWidth: 34 }}>
        <div className="label" style={{ color: status === "advanced" ? "var(--success)" : "var(--text-primary)", fontWeight: 700, lineHeight: "14px" }}>
          {record}
        </div>
        {detail && <div style={{ fontSize: 10, lineHeight: "12px", color: "var(--text-secondary)" }}>{detail}</div>}
      </div>
    </div>
  );
}

function BracketLine({ series, seriesState, controlledTeamSlug }: { series: InternationalSeries; seriesState: SeriesState; controlledTeamSlug: string }) {
  const left = teamsBySlug.get(series.leftTeamSlug);
  const right = teamsBySlug.get(series.rightTeamSlug);
  const result = seriesState[series.id];
  if (!left || !right) return null;
  const style = (slug: string): React.CSSProperties =>
    result ? (result.winnerTeamSlug === slug ? { fontWeight: 700 } : { opacity: 0.45 }) : {};
  const involvesUser = series.leftTeamSlug === controlledTeamSlug || series.rightTeamSlug === controlledTeamSlug;
  return (
    <div
      className="body-small flex items-center gap-[6px] text-[var(--text-primary)]"
      style={{
        padding: "4px 6px",
        borderRadius: 8,
        background: involvesUser ? "color-mix(in srgb, var(--text-highlight) 8%, transparent)" : "transparent",
      }}
    >
      <span className="flex flex-1 items-center gap-[6px]" style={style(left.slug)}>
        <TeamRosterLink slug={left.slug} title={`Open ${left.name} roster`} className="flex items-center gap-[6px]">
          <TeamLogo team={left} size={18} />
          {left.abbreviation}
        </TeamRosterLink>
      </span>
      <span className="label shrink-0 text-[var(--text-secondary)]">{result ? `${result.leftWins}–${result.rightWins}` : "vs"}</span>
      <span className="flex flex-1 items-center justify-end gap-[6px]" style={style(right.slug)}>
        <TeamRosterLink slug={right.slug} title={`Open ${right.name} roster`} className="flex items-center gap-[6px]">
          {right.abbreviation}
          <TeamLogo team={right} size={18} />
        </TeamRosterLink>
      </span>
    </div>
  );
}
