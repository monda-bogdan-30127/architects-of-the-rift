"use client";

// SPIRIT_VOLATILITY, anexa — turneul internațional în curs (din `rift-season-phase`), pentru coloana din dreapta a
// dashboard-ului: cât ține un turneu, clasamentul lui înlocuiește „Region Standings” pe toate paginile. Fără scriere:
// tragerile la sorți sunt deterministe, deci aceleași cu cele salvate de pagina turneului (ca în Rosters).

import { useEffect, useState } from "react";
import { readStorageItem } from "@/app/utils/safeStorage";
import { formatInternationalLabel } from "@/app/data/internationalFormats";
import { readInternationalRecord, readSeasonPhase, SEASON_PHASE_EVENT } from "@/app/utils/internationalStorage";
import { resolveInternational, type InternationalState, type InternationalView } from "@/app/utils/internationalBracket";
import { OTHER_LEAGUES_EVENT } from "@/app/utils/otherLeaguesController";
import type { SeriesState } from "@/app/utils/leagueBracket";

export type ActiveInternational = {
  /** „MSI 2027”. */
  label: string;
  state: InternationalState;
  view: InternationalView;
  seriesState: SeriesState;
  controlledTeamSlug: string;
};

function readActiveInternational(): ActiveInternational | null {
  const phase = readSeasonPhase();
  if (phase === "split") return null;
  const record = readInternationalRecord(phase.international, phase.year);
  if (!record) return null;
  let seriesState: SeriesState = {};
  let controlledTeamSlug = "";
  try {
    seriesState = JSON.parse(readStorageItem("rift-series-state") ?? "{}") as SeriesState;
    controlledTeamSlug = (JSON.parse(readStorageItem("rift-draft-save") ?? "null") as { controlledTeamSlug?: string } | null)?.controlledTeamSlug ?? "";
  } catch {
    // salvarea coruptă: clasamentul tot se poate arăta, fără rezultate / fără echipa userului
  }
  const resolved = resolveInternational(record.state, seriesState);
  return {
    label: formatInternationalLabel(phase.international, phase.year),
    state: resolved.state,
    view: resolved.view,
    seriesState,
    controlledTeamSlug,
  };
}

/**
 * Turneul internațional în curs, recitit la schimbările de fază, de serii și de progresul celorlalte ligi.
 * `undefined` până la prima citire (server / hidratare), ca să nu apară o clipă clasamentul greșit.
 */
export function useActiveInternational(): ActiveInternational | null | undefined {
  const [active, setActive] = useState<ActiveInternational | null | undefined>(undefined);
  useEffect(() => {
    const load = () => setActive(readActiveInternational());
    load();
    const events = ["storage", "rift-series-state-updated", OTHER_LEAGUES_EVENT, SEASON_PHASE_EVENT];
    events.forEach((name) => window.addEventListener(name, load));
    return () => events.forEach((name) => window.removeEventListener(name, load));
  }, []);
  return active;
}
