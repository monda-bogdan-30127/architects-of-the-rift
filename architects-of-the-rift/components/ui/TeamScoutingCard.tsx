"use client";

// ROSTERS_SCOUTING §2 — cartonașul de scouting de deasupra jucătorilor, pe selecția de la STATS (datele din
// app/utils/teamScouting.ts).

import Image from "next/image";
import TeamLogo from "@/components/ui/TeamLogo";
import { champions } from "@/app/data/champions";
import { teams } from "@/app/data/teams";
import type { Role } from "@/app/types/champion";
import { winrate, type ScoutingChampion, type ScoutingRecord, type ScoutingSeries, type TeamScouting } from "@/app/utils/teamScouting";

const championsById = new Map(champions.map((champion) => [champion.id, champion]));
const teamsBySlug = new Map(teams.map((team) => [team.slug, team]));
const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const ROLE_LABELS: Record<Role, string> = { top: "Top", jungle: "Jungle", mid: "Mid", adc: "ADC", support: "Support" };

const recordText = (entry: ScoutingRecord) => `${entry.wins}–${entry.losses}`;
const percent = (entry: ScoutingRecord) => `${winrate(entry.wins, entry.wins + entry.losses)}%`;

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <p className="uppercase text-[var(--text-secondary)]" style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em" }}>
      {children}
    </p>
  );
}

/** Ultimele serii: W/L cu logo-ul mic al adversarului (cea mai recentă prima). */
export function SeriesForm({ series, size = 18 }: { series: ScoutingSeries[]; size?: number }) {
  return (
    <div className="flex items-center gap-[6px]" data-series-form>
      {series.map((entry) => {
        const opponent = teamsBySlug.get(entry.opponentSlug);
        return (
          <span
            key={entry.seriesId}
            title={`${entry.won ? "Won" : "Lost"} vs ${opponent?.name ?? entry.opponentSlug}`}
            className="flex items-center gap-[4px] rounded-[6px]"
            style={{
              padding: "2px 6px 2px 4px",
              border: `1px solid ${entry.won ? "var(--success)" : "var(--danger)"}`,
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 700, color: entry.won ? "var(--success)" : "var(--danger)" }}>{entry.won ? "W" : "L"}</span>
            {opponent && <TeamLogo team={opponent} size={size} />}
          </span>
        );
      })}
    </div>
  );
}

/** Un campion: iconița, numele și „5G · 60%” (compact: fără nume, care rămâne în tooltip). */
function ChampionLine({ entry, compact = false }: { entry: ScoutingChampion; compact?: boolean }) {
  const champion = championsById.get(entry.championId);
  return (
    <div className="flex min-w-0 items-center gap-[6px]" title={champion?.name ?? entry.championId}>
      {champion?.image && (
        <span className="relative shrink-0 overflow-hidden rounded-[4px]" style={{ width: compact ? 20 : 26, height: compact ? 20 : 26 }}>
          <Image src={champion.image} alt="" fill sizes="26px" style={{ objectFit: "cover" }} />
        </span>
      )}
      {compact ? (
        <span className="shrink-0 text-[var(--text-secondary)]" style={{ fontSize: 11 }}>
          {entry.games}G · {winrate(entry.wins, entry.games)}%
        </span>
      ) : (
        // PLAYTEST_2 C3: numele pe un rând întreg, cifrele sub el (numele complet și la hover).
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[var(--text-primary)]" style={{ fontSize: 12, lineHeight: "15px", fontWeight: 600 }}>
            {champion?.name ?? entry.championId}
          </span>
          <span className="text-[var(--text-secondary)]" style={{ fontSize: 11, lineHeight: "14px" }}>
            {entry.games}G · {winrate(entry.wins, entry.games)}%
          </span>
        </span>
      )}
    </div>
  );
}

export function RoleChampions({ scouting, top, compact = false }: { scouting: TeamScouting; top: number; compact?: boolean }) {
  return (
    <div className="grid gap-[12px]" style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}>
      {ROLES.map((role) => (
        <div key={role} className="flex min-w-0 flex-col gap-[6px]">
          <span className="text-[var(--text-secondary)]" style={{ fontSize: 11, fontWeight: 700 }}>{ROLE_LABELS[role]}</span>
          {scouting.championsByRole[role].slice(0, top).map((entry) => (
            <ChampionLine key={entry.championId} entry={entry} compact={compact} />
          ))}
          {scouting.championsByRole[role].length === 0 && <span className="body-small text-[var(--text-secondary)]">—</span>}
        </div>
      ))}
    </div>
  );
}

export default function TeamScoutingCard({ scouting, selectionLabel }: { scouting: TeamScouting; selectionLabel: string }) {
  const totalGames = scouting.games.wins + scouting.games.losses;
  return (
    <section className="flex flex-col gap-[16px] rounded-[16px] bg-[var(--bg-surface)]" style={{ padding: 20 }} data-scouting-card>
      <div className="flex items-center justify-between gap-[12px]">
        <h3 className="text-[var(--text-primary)]" style={{ fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>
          Scouting
        </h3>
        <span className="truncate text-[var(--text-secondary)]" style={{ fontSize: 12 }}>{selectionLabel}</span>
      </div>

      {totalGames === 0 ? (
        <p className="body-small text-[var(--text-secondary)]">No games in this selection yet</p>
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-x-[32px] gap-y-[12px]">
            <div className="flex flex-col gap-[6px]">
              <Heading>Form</Heading>
              <p className="text-[var(--text-primary)]" style={{ fontSize: 14, fontWeight: 600 }}>
                {scouting.series && (
                  <>
                    Series {recordText(scouting.series)}
                    <span className="text-[var(--text-secondary)]"> · </span>
                  </>
                )}
                Games {recordText(scouting.games)} <span className="text-[var(--text-secondary)]">({percent(scouting.games)})</span>
              </p>
              {scouting.lastSeries.length > 0 && <SeriesForm series={scouting.lastSeries} />}
            </div>
            {scouting.sides && (
              <div className="flex flex-col gap-[6px]">
                <Heading>Sides</Heading>
                <p className="text-[var(--text-primary)]" style={{ fontSize: 14, fontWeight: 600 }}>
                  <span style={{ color: "var(--info)" }}>Blue</span> {recordText(scouting.sides.blue)}{" "}
                  <span className="text-[var(--text-secondary)]">({percent(scouting.sides.blue)})</span>
                </p>
                <p className="text-[var(--text-primary)]" style={{ fontSize: 14, fontWeight: 600 }}>
                  <span style={{ color: "var(--danger)" }}>Red</span> {recordText(scouting.sides.red)}{" "}
                  <span className="text-[var(--text-secondary)]">({percent(scouting.sides.red)})</span>
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-[8px]">
            <Heading>Most played</Heading>
            <RoleChampions scouting={scouting} top={3} />
          </div>

          {scouting.fromArchive && (
            <p className="body-small text-[var(--text-secondary)]" style={{ fontSize: 11 }}>
              Series results and sides are kept only for the current split.
            </p>
          )}
        </>
      )}

      {scouting.titles.length > 0 && (
        <div className="flex flex-col gap-[6px]">
          <Heading>Titles · {scouting.titles.length}</Heading>
          <div className="flex flex-wrap gap-[6px]">
            {scouting.titles.map((title) => (
              <span
                key={title.label}
                className="rounded-[6px] text-[var(--text-highlight)]"
                style={{ fontSize: 12, fontWeight: 600, padding: "2px 8px", border: "1px solid var(--border-default)" }}
              >
                {title.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
