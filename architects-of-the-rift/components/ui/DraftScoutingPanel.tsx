"use client";

// ROSTERS_SCOUTING §4 — panoul de scouting din prima fază de ban-uri (închis implicit): forma adversarului (ultimele 5
// serii) și primii 2 campioni pe rol, din app/utils/teamScouting.ts, pe split-ul curent, toate competițiile lui (la un
// turneu: turneul și split-ul ligii lui), în vederea sincronizată. Doar afișare: AI-ul de draft nu citește de aici.

import { useMemo, useState } from "react";
import { readStorageItem } from "@/app/utils/safeStorage";
import { CURRENT_SPLIT_SELECTION, readStatSources } from "@/app/draft-engine/gameLogStorage";
import { readSplitFormatMode } from "@/app/draft-engine/storageMigration";
import type { InternationalRegion } from "@/app/data/internationalFormats";
import type { SeriesState } from "@/app/utils/leagueBracket";
import { getCurrentSplit, getCurrentSplitInfo } from "@/app/utils/splitHistoryStorage";
import { buildSyncedView, syncedGameLog } from "@/app/utils/syncedView";
import { computeTeamScouting } from "@/app/utils/teamScouting";
import { RoleChampions, SeriesForm } from "@/components/ui/TeamScoutingCard";

function readSeriesState(): SeriesState {
  try {
    return JSON.parse(readStorageItem("rift-series-state") ?? "{}") as SeriesState;
  } catch {
    return {};
  }
}

export default function DraftScoutingPanel({ teamSlug, teamName, userRegion }: { teamSlug: string; teamName: string; userRegion: string }) {
  const [open, setOpen] = useState(false);
  // Citit o dată pe joc (panoul se montează din nou la fiecare draft).
  const scouting = useMemo(() => {
    if (typeof window === "undefined") return null;
    const info = getCurrentSplitInfo();
    const view = buildSyncedView(readSeriesState(), userRegion.toLowerCase() as InternationalRegion, info.year, info.split, readSplitFormatMode(getCurrentSplit()));
    const sources = readStatSources(info.year, info.split);
    return computeTeamScouting(
      { ...sources, log: syncedGameLog(sources.log, view) },
      teamSlug,
      { split: CURRENT_SPLIT_SELECTION, competition: "all", stage: "all" },
      view.seriesState,
      [],
    );
  }, [teamSlug, userRegion]);
  if (!scouting) return null;
  const games = scouting.games.wins + scouting.games.losses;

  return (
    <div style={{ borderBottom: "1px solid var(--divider)", flexShrink: 0 }} data-draft-scouting>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="label"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          padding: "7px 14px",
          background: "none",
          border: "none",
          cursor: "pointer",
          fontSize: 10,
          letterSpacing: "0.12em",
          color: "var(--text-secondary)",
          textAlign: "left",
        }}
      >
        <span style={{ display: "inline-block", transform: open ? "rotate(90deg)" : "none", transition: "transform 0.15s ease" }}>▸</span>
        SCOUTING: {teamName.toUpperCase()}
        {games > 0 && scouting.series && (
          <span style={{ color: "var(--text-muted)", letterSpacing: "0.04em" }}>
            · SERIES {scouting.series.wins}–{scouting.series.losses} · GAMES {scouting.games.wins}–{scouting.games.losses}
          </span>
        )}
      </button>
      {open && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "0 14px 10px" }}>
          {games === 0 ? (
            <p className="body-small" style={{ color: "var(--text-secondary)" }}>No games in this selection yet</p>
          ) : (
            <>
              {scouting.lastSeries.length > 0 && <SeriesForm series={scouting.lastSeries} size={16} />}
              <RoleChampions scouting={scouting} top={2} compact />
            </>
          )}
        </div>
      )}
    </div>
  );
}
