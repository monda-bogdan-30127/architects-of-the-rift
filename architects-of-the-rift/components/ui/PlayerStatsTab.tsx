"use client";

// PLAYTEST_1_FIXES §9.3 — Roster → STATS: selectorul (split, competiție, stage), sumarul și tabelul de campioni
// (ca pe gol.gg, fără KP). Datele vin din jurnalul de joc, din arhiva pe split și din „Legacy” (gameLogStorage).

import { useEffect, useMemo, useState } from "react";
import { getRegisteredChampionById } from "@/app/draft-engine/championRegistry";
import {
  CAREER_SELECTION,
  CURRENT_SPLIT_SELECTION,
  LEGACY_SELECTION,
  competitionKey,
  competitionLabel,
  listStatCompetitions,
  listStatSplits,
  type ChampionStatLine,
  type GameStage,
  type PlayerStatSummary,
  type StatSelection,
  type StatSources,
} from "@/app/draft-engine/gameLogStorage";
import { formatSplitLabel, type CurrentSplit } from "@/app/utils/splitHistoryStorage";

type Option = { value: string; label: string };

function Chip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="uppercase"
      style={{
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: "0.06em",
        padding: "3px 10px",
        borderRadius: 6,
        border: `1px solid ${active ? "var(--text-highlight)" : "var(--border-default)"}`,
        background: active ? "color-mix(in srgb, var(--text-highlight) 12%, transparent)" : "transparent",
        color: active ? "var(--text-highlight)" : "var(--text-secondary)",
        cursor: "pointer",
        transition: "all 0.15s ease",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </button>
  );
}

function ChipRow({ title, options, value, onChange }: { title: string; options: Option[]; value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-[8px]">
      <span className="uppercase text-[var(--text-secondary)]" style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", minWidth: 84 }}>
        {title}
      </span>
      {options.map((option) => (
        <Chip key={option.value} active={option.value === value} label={option.label} onClick={() => onChange(option.value)} />
      ))}
    </div>
  );
}

const STAGE_OPTIONS: Option[] = [
  { value: "regular", label: "Regular Season" },
  { value: "playoff", label: "Playoffs" },
  { value: "all", label: "All" },
];

/** Selectorul: split-urile cu date (curentul mereu primul), Career, Legacy (dacă există). */
export function StatFilters({
  sources,
  currentSplit,
  selection,
  onChange,
  playerId,
}: {
  playerId?: string | null;
  sources: StatSources;
  currentSplit: CurrentSplit;
  selection: StatSelection;
  onChange: (selection: StatSelection) => void;
}) {
  const splitOptions = useMemo<Option[]>(() => {
    const options: Option[] = [{ value: CURRENT_SPLIT_SELECTION, label: formatSplitLabel(currentSplit) }];
    for (const split of listStatSplits(sources)) {
      if (split.key === sources.currentSplitKey) continue;
      // STORAGE_COMPACTION §2: anii vechi sunt comasați (split null); cei mai vechi de 5 ani, „Before 20XX”.
      const label =
        split.before !== undefined
          ? `Before ${split.before}`
          : split.split === null
            ? `${split.year} · Full year`
            : formatSplitLabel({ year: split.year, split: split.split });
      options.push({ value: split.key, label });
    }
    options.push({ value: CAREER_SELECTION, label: "Career" });
    if (sources.legacy) options.push({ value: LEGACY_SELECTION, label: "Legacy" });
    return options;
  }, [sources, currentSplit]);

  const competitions = useMemo(() => listStatCompetitions(sources, selection.split, playerId), [sources, selection.split, playerId]);
  const isLegacy = selection.split === LEGACY_SELECTION;
  // Alt jucător fără jocuri în competiția aleasă: filtrul revine la All.
  const competitionMissing = selection.competition !== "all" && !competitions.some((competition) => competitionKey(competition) === selection.competition);
  useEffect(() => {
    if (competitionMissing) onChange({ ...selection, competition: "all" });
  }, [competitionMissing, onChange, selection]);

  return (
    <div className="flex flex-col gap-[6px]">
      <ChipRow
        title="Split"
        options={splitOptions}
        value={selection.split}
        onChange={(split) => onChange({ ...selection, split, competition: "all" })}
      />
      {/* Competiția apare doar când sunt mai multe (liga + turneele internaționale). */}
      {!isLegacy && competitions.length > 1 ? (
        <ChipRow
          title="Competition"
          options={[{ value: "all", label: "All" }, ...competitions.map((competition) => ({ value: competitionKey(competition), label: competitionLabel(competition) }))]}
          value={selection.competition}
          onChange={(competition) => onChange({ ...selection, competition })}
        />
      ) : null}
      {!isLegacy ? (
        <ChipRow title="Stage" options={STAGE_OPTIONS} value={selection.stage} onChange={(stage) => onChange({ ...selection, stage: stage as GameStage | "all" })} />
      ) : null}
      {isLegacy ? (
        <p className="text-[var(--text-secondary)]" style={{ fontSize: 12, lineHeight: "16px" }}>
          Stats recorded before split tracking: no K/D/A per champion and no stage split.
        </p>
      ) : !isLegacy && competitions.length === 1 ? (
        <p className="uppercase text-[var(--text-secondary)]" style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em" }}>
          {competitionLabel(competitions[0])}
        </p>
      ) : null}
    </div>
  );
}

const fmt1 = (value: number) => value.toFixed(1);
const kdaRatio = (kills: number, deaths: number, assists: number) => (kills + assists) / Math.max(1, deaths);

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col" style={{ minWidth: 0 }}>
      <span className="uppercase text-[var(--text-secondary)]" style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em" }}>
        {label}
      </span>
      <span className="text-[var(--text-primary)]" style={{ fontSize: 16, lineHeight: "22px", fontWeight: 600 }}>
        {value}
      </span>
    </div>
  );
}

export function StatSummary({ summary }: { summary: PlayerStatSummary }) {
  const { games, wins, losses, kda } = summary;
  const avg = (value: number) => (kda && kda.games > 0 ? fmt1(value / kda.games) : "—");
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: "8px 16px" }}>
      <SummaryItem label="Games" value={String(games)} />
      <SummaryItem label="W–L" value={`${wins}–${losses}`} />
      <SummaryItem label="Winrate" value={games > 0 ? `${Math.round((wins / games) * 100)}%` : "—"} />
      <SummaryItem label="K / D / A" value={kda ? `${avg(kda.kills)} / ${avg(kda.deaths)} / ${avg(kda.assists)}` : "—"} />
      <SummaryItem label="KDA" value={kda ? kdaRatio(kda.kills, kda.deaths, kda.assists).toFixed(2) : "—"} />
      <SummaryItem label="Avg Score" value={games > 0 ? (summary.scoreSum / games).toFixed(2) : "—"} />
      <SummaryItem label="Game MVPs" value={String(summary.gameMvps)} />
    </div>
  );
}

type SortKey = "champion" | "games" | "wins" | "losses" | "winrate" | "kills" | "deaths" | "assists" | "kda" | "score";

const COLUMNS: { key: SortKey; label: string; align: "left" | "right" }[] = [
  { key: "champion", label: "Champion", align: "left" },
  { key: "games", label: "Games", align: "right" },
  { key: "wins", label: "W", align: "right" },
  { key: "losses", label: "L", align: "right" },
  { key: "winrate", label: "Winrate", align: "right" },
  { key: "kills", label: "K", align: "right" },
  { key: "deaths", label: "D", align: "right" },
  { key: "assists", label: "A", align: "right" },
  { key: "kda", label: "KDA", align: "right" },
  { key: "score", label: "Score", align: "right" },
];

const championName = (championId: string) => getRegisteredChampionById(championId)?.name ?? championId;

function sortValue(line: ChampionStatLine, key: SortKey): number | string {
  const per = (value: number) => (line.hasKda ? value / Math.max(1, line.games) : -1);
  switch (key) {
    case "champion":
      return championName(line.championId);
    case "games":
      return line.games;
    case "wins":
      return line.wins;
    case "losses":
      return line.losses;
    case "winrate":
      return line.wins / Math.max(1, line.games);
    case "kills":
      return per(line.kills);
    case "deaths":
      return per(line.deaths);
    case "assists":
      return per(line.assists);
    case "kda":
      return line.hasKda ? kdaRatio(line.kills, line.deaths, line.assists) : -1;
    case "score":
      return line.scoreSum / Math.max(1, line.games);
  }
}

/** Tabelul de campioni: sortabil pe orice coloană (click pe antet = schimbă direcția), implicit după Games. */
export function ChampionStatsTable({ lines, emptyText = "No games in this selection." }: { lines: ChampionStatLine[]; emptyText?: string }) {
  const [sort, setSort] = useState<{ key: SortKey; direction: "asc" | "desc" }>({ key: "games", direction: "desc" });

  const sorted = useMemo(() => {
    const factor = sort.direction === "asc" ? 1 : -1;
    return [...lines].sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      const primary = typeof va === "string" && typeof vb === "string" ? va.localeCompare(vb) : (va as number) - (vb as number);
      if (primary !== 0) return primary * factor;
      // Departajare stabilă: mai multe jocuri, apoi numele.
      return b.games - a.games || championName(a.championId).localeCompare(championName(b.championId));
    });
  }, [lines, sort]);

  const onHeader = (key: SortKey) =>
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: key === "champion" ? "asc" : "desc" },
    );

  if (lines.length === 0) {
    return (
      <p className="text-[var(--text-secondary)]" style={{ fontSize: 13, lineHeight: "20px" }}>
        {emptyText}
      </p>
    );
  }

  const cell = (align: "left" | "right") => ({ padding: "5px 6px", textAlign: align, whiteSpace: "nowrap" as const });

  return (
    <div style={{ maxHeight: 360, overflow: "auto", border: "1px solid var(--border-default)", borderRadius: 8 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
        <thead style={{ position: "sticky", top: 0, background: "var(--bg-elevated)", zIndex: 1 }}>
          <tr>
            {COLUMNS.map((column) => {
              const active = sort.key === column.key;
              return (
                <th
                  key={column.key}
                  onClick={() => onHeader(column.key)}
                  className="uppercase"
                  aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
                  style={{
                    ...cell(column.align),
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    cursor: "pointer",
                    userSelect: "none",
                    color: active ? "var(--text-highlight)" : "var(--text-secondary)",
                    borderBottom: "1px solid var(--border-default)",
                  }}
                >
                  {column.label}
                  {active ? (sort.direction === "asc" ? " ▲" : " ▼") : ""}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((line) => {
            const per = (value: number) => (line.hasKda ? fmt1(value / Math.max(1, line.games)) : "—");
            return (
              <tr key={line.championId} style={{ borderBottom: "1px solid color-mix(in srgb, var(--border-default) 50%, transparent)" }}>
                <td className="text-[var(--text-primary)]" style={{ ...cell("left"), fontWeight: 600 }}>
                  {championName(line.championId)}
                </td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>{line.games}</td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>{line.wins}</td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>{line.losses}</td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>{Math.round((line.wins / Math.max(1, line.games)) * 100)}%</td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>{per(line.kills)}</td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>{per(line.deaths)}</td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>{per(line.assists)}</td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>
                  {line.hasKda ? kdaRatio(line.kills, line.deaths, line.assists).toFixed(2) : "—"}
                </td>
                <td className="text-[var(--text-secondary)]" style={cell("right")}>{(line.scoreSum / Math.max(1, line.games)).toFixed(2)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
