"use client";

import { useMemo, useSyncExternalStore } from "react";
import { getBaseWorld, parseLeagueWorld, readLeagueWorldRaw, subscribeLeagueWorld, type LeagueWorld } from "@/app/utils/leagueEditor";

/**
 * LEAGUE_EDITOR §B — lumea din editorul de ligă. `enabled` = LEAGUE ROSTERS pe Custom; altfel `null` (jocul pornește
 * din rosterele reale, exact ca înainte). Fără lucru salvat, lumea e cea reală.
 */
export default function useLeagueWorld(enabled: boolean): LeagueWorld | null {
  const raw = useSyncExternalStore(subscribeLeagueWorld, readLeagueWorldRaw, () => null);
  return useMemo(() => (enabled ? parseLeagueWorld(raw) ?? getBaseWorld() : null), [enabled, raw]);
}
