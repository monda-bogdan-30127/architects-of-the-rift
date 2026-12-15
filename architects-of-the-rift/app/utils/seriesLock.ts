"use client";

// DRAFT_LOCK §2.1 — o serie începută nu se mai poate părăsi. Blocarea se deduce din ce e deja salvat, fără o cheie
// nouă: seria activă (`rift-active-series-draft`, scrisă la ENTER SERIES și la fiecare acțiune din draft) a userului,
// fără rezultat în `rift-series-state`. Rezultatul seriei și ștergerea seriei active se scriu în același commit
// (useDraftEngine.finishCurrentGame), iar NEW GAME șterge seria activă: atunci blocarea se ridică.
// Fără importuri grele (draftEngine, datele campionilor): modulul e citit de gardă pe fiecare pagină.

import { useMemo } from "react";
import { useStoredString } from "@/app/hooks/useClientStorage";

const ACTIVE_DRAFT_SERIES_KEY = "rift-active-series-draft";
const SERIES_STATE_KEY = "rift-series-state";

export type LockedSeries = {
  seriesId: string;
  blueTeamSlug: string;
  redTeamSlug: string;
  /** Jocul curent al seriei (după un joc terminat, următorul, chiar dacă rezultatele sunt încă deschise). */
  gameNumber: number;
  href: string;
};

const seriesDraftHref = (seriesId: string) => `/gameplay-dashboard/series/${seriesId}/draft`;

type StoredActiveSeries = {
  seriesId?: unknown;
  blueTeamSlug?: unknown;
  redTeamSlug?: unknown;
  userSide?: unknown;
  currentGameNumber?: unknown;
};

/** Seria blocată din valorile brute ale celor două chei (null = nicio serie în curs). */
function parseLockedSeries(activeRaw: string | null, seriesStateRaw: string | null): LockedSeries | null {
  if (!activeRaw) return null;
  let active: StoredActiveSeries;
  try {
    active = JSON.parse(activeRaw) as StoredActiveSeries;
  } catch {
    return null;
  }
  if (!active || typeof active.seriesId !== "string" || !active.seriesId) return null;
  // O serie fără user (AI vs AI) nu blochează nimic.
  if (active.userSide !== "blue" && active.userSide !== "red") return null;
  if (seriesStateRaw) {
    try {
      const state = JSON.parse(seriesStateRaw) as Record<string, unknown> | null;
      if (state && typeof state === "object" && state[active.seriesId]) return null;
    } catch {
      // Starea seriilor coruptă: blocarea rămâne (seria activă e singura sursă sigură).
    }
  }
  return {
    seriesId: active.seriesId,
    blueTeamSlug: typeof active.blueTeamSlug === "string" ? active.blueTeamSlug : "",
    redTeamSlug: typeof active.redTeamSlug === "string" ? active.redTeamSlug : "",
    gameNumber: typeof active.currentGameNumber === "number" ? active.currentGameNumber : 1,
    href: seriesDraftHref(active.seriesId),
  };
}

/** Seria blocată, din localStorage (null pe server și la hidratare). */
export function useLockedSeries(): LockedSeries | null {
  const activeRaw = useStoredString(ACTIVE_DRAFT_SERIES_KEY);
  // Starea seriilor (mare) se citește doar când există o serie activă.
  const seriesStateRaw = useStoredString(activeRaw ? SERIES_STATE_KEY : "");
  return useMemo(() => parseLockedSeries(activeRaw, seriesStateRaw), [activeRaw, seriesStateRaw]);
}
