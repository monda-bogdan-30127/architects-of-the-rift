"use client";

import { afterCommit, runAtomically, safeRemoveItem } from "@/app/utils/safeStorage";

import { findSeriesMeta } from "@/app/utils/seriesLookup";
import { useEffect, useMemo, useRef, useState } from "react";
import { getTeams } from "@/app/data/teamRegistry";
import type { Role } from "@/app/types/champion";
import type { ActiveDraftSeries, DraftSave, Side } from "@/app/draft-engine/draftTypes";
import { migrateAllRiftStorage, normalizeActiveDraftSeries } from "@/app/draft-engine/storageMigration";
import { useIsClient } from "@/app/hooks/useClientStorage";
import {
  ACTIVE_DRAFT_SERIES_KEY,
  SAVE_KEY,
  SERIES_STATE_KEY,
  advanceSeries,
  commitActionToGame,
  completeCurrentGame,
  countSeriesWins,
  createInitialSeries,
  getAiChoice,
  getCurrentGame,
  getCurrentGameUnavailableChampionIds,
  getCurrentStep,
  getLockedChampionIdsForSide,
  isGameFullyDrafted,
  readJson,
  resolveFinishedDraftAssignments,
  resolveSeriesResult,
  seriesIsFinished,
  swapAssignedRoles,
  writeJson,
  getRequiredWins,
  recordBotFocus,
} from "@/app/draft-engine/draftEngine";

export function useDraftEngine(seriesId: string) {
  const [series, setSeries] = useState<ActiveDraftSeries | null>(null);
  const [draftSave, setDraftSave] = useState<DraftSave | null>(null);
  const [loadedSeriesId, setLoadedSeriesId] = useState<string | null>(null);
  /** DRAFT_LOCK §2: seria are deja rezultat (link vechi, reîncărcare după final): nu se joacă din nou. */
  const [alreadyPlayed, setAlreadyPlayed] = useState(false);
  /** Seria s-a terminat în pagina asta: nu se mai scrie înapoi ca serie activă (ar bloca din nou jocul). */
  const finishedRef = useRef(false);
  const isClient = useIsClient();

  // Încărcarea din localStorage: o singură dată pe seriesId, după hidratare
  // („adjusting state when a prop changes” — fără setState în useEffect).
  // Migrarea e idempotentă, deci e sigur s-o rulăm aici înainte de citire.
  if (isClient && seriesId && loadedSeriesId !== seriesId) {
    setLoadedSeriesId(seriesId);
    migrateAllRiftStorage();

    const save = readJson<DraftSave>(SAVE_KEY);
    setDraftSave(save);

    const savedActiveSeries = readJson<ActiveDraftSeries>(ACTIVE_DRAFT_SERIES_KEY);
    const played = Boolean(readJson<Record<string, unknown>>(SERIES_STATE_KEY)?.[seriesId]);
    setAlreadyPlayed(played);
    setSeries(
      played
        ? null
        : savedActiveSeries && savedActiveSeries.seriesId === seriesId
          ? normalizeActiveDraftSeries(savedActiveSeries, save?.controlledTeamSlug ?? null)
          : // INTERNATIONALS §2: fără seria activă salvată, formatul vine din definiția seriei (programul ligii sau
            // starea turneului), nu din id (un Swiss Bo1 ar deveni Bo3).
            createInitialSeries(seriesId, save?.controlledTeamSlug ?? "", findSeriesMeta(seriesId))
    );
  }

  // DRAFT_LOCK §2.4: fiecare schimbare (ban, pick, SWAP, rezultatele deschise) se salvează imediat.
  useEffect(() => {
    if (!series || finishedRef.current) return;
    writeJson(ACTIVE_DRAFT_SERIES_KEY, series);
  }, [series]);

  const currentGame = useMemo(() => getCurrentGame(series), [series]);
  const currentStep = useMemo(() => getCurrentStep(currentGame), [currentGame]);
  // Gardă: pagina de draft e pentru seriile userului; o serie fără user (null) nu trebuie să crape.
  const userSide: Side = series?.userSide ?? "blue";
  const aiSide: Side = userSide === "blue" ? "red" : "blue";
  const blueTeam = useMemo(
    () => (series ? getTeams().find((team) => team.slug === series.blueTeamSlug) ?? null : null),
    [series]
  );
  const redTeam = useMemo(
    () => (series ? getTeams().find((team) => team.slug === series.redTeamSlug) ?? null : null),
    [series]
  );

  const unavailableChampionIds = useMemo(() => {
    if (!series || !currentGame) return new Set<string>();
    return getCurrentGameUnavailableChampionIds(series, currentGame);
  }, [series, currentGame]);

  const blueLockedChampionIds = useMemo(
    () => (series ? getLockedChampionIdsForSide(series, "blue") : []),
    [series]
  );
  const redLockedChampionIds = useMemo(
    () => (series ? getLockedChampionIdsForSide(series, "red") : []),
    [series]
  );

  const { blueWins, redWins } = useMemo(
    () => (series ? countSeriesWins(series) : { blueWins: 0, redWins: 0 }),
    [series]
  );

  const isUserTurn =
    currentStep != null && currentStep.side === userSide && !currentGame?.completed;
  const allPicksCompleted =
    currentGame != null && currentGame.picksBlue.length === 5 && currentGame.picksRed.length === 5;
  const canSwapRoles =
    !!series && !!currentGame && allPicksCompleted && !currentStep && !currentGame.completed;
  const readyDisabled = !series || !currentGame || !isGameFullyDrafted(currentGame);

  function patchCurrentGame(transform: (game: NonNullable<typeof currentGame>) => NonNullable<typeof currentGame>) {
    setSeries((prev) => {
      if (!prev) return prev;
      const game = getCurrentGame(prev);
      if (!game) return prev;

      return {
        ...prev,
        games: prev.games.map((entry) => (entry.number === game.number ? transform(game) : entry)),
      };
    });
  }

  function commitAction(championId: string, side: Side, action: "ban" | "pick") {
    setSeries((prev) => {
      if (!prev) return prev;
      const game = getCurrentGame(prev);
      if (!game) return prev;

      // FEEDBACK_FIXES §1: pick-ul userului nu se blochează pe slotul din ordinea pick-urilor
      // (ordinea de pick nu e o asignare). Rolul userului se scrie doar când îl alege el (swap).
      const step = getCurrentStep(game);
      const withFocus = step && step.side === side && step.action === action ? recordBotFocus(game, prev, draftSave, step) : game;
      const nextGame = commitActionToGame(withFocus, championId, side, action, null);
      return {
        ...prev,
        games: prev.games.map((entry) => (entry.number === game.number ? nextGame : entry)),
      };
    });
  }

  function swapRoles(side: Side, sourceRole: Role, targetRole: Role) {
    patchCurrentGame((game) => swapAssignedRoles(game, side, sourceRole, targetRole));
  }

  /** "unsaved": rezultatul seriei nu s-a putut salva (memoria plină); seria rămâne cum era. */
  function finishCurrentGame(): "series-finished" | "next-game" | "idle" | "unsaved" {
    if (!series || !currentGame) return "idle";

    // STORAGE_SAFETY §2: jocul (jurnalul de joc, istoricul, Spirit-ul, MVP-ul) și starea seriei se salvează împreună
    // sau deloc. Nesalvat → seria rămâne cum era înainte de READY.
    let outcome: { series: ActiveDraftSeries; finished: boolean } | null = null;
    const saved = runAtomically(() => {
      const completedSeries = completeCurrentGame(series, draftSave);
      const nextWins = countSeriesWins(completedSeries);
      const hitRequiredWins =
        nextWins.blueWins >= getRequiredWins(completedSeries.bo) ||
        nextWins.redWins >= getRequiredWins(completedSeries.bo);

      if (hitRequiredWins || seriesIsFinished(completedSeries)) {
        const existingSeriesState = readJson<Record<string, import("@/app/draft-engine/draftTypes").SeriesResult>>(SERIES_STATE_KEY) ?? {};
        const resolved = resolveSeriesResult(completedSeries);
        if (resolved) {
          writeJson(SERIES_STATE_KEY, { ...existingSeriesState, [completedSeries.seriesId]: resolved });
          afterCommit(() => window.dispatchEvent(new Event("rift-series-state-updated")));
        }
        safeRemoveItem(ACTIVE_DRAFT_SERIES_KEY);
        outcome = { series: completedSeries, finished: true };
        return;
      }

      // DRAFT_LOCK §2.4: ecranul de rezultate al jocului terminat rămâne deschis și după reîncărcare.
      const nextSeries = { ...advanceSeries(completedSeries), pendingResultsGame: currentGame.number };
      // Seria activă cu jocul nou, în același commit (altfel, după reload jocul s-ar juca din nou).
      writeJson(ACTIVE_DRAFT_SERIES_KEY, nextSeries);
      outcome = { series: nextSeries, finished: false };
    });
    const result = outcome as { series: ActiveDraftSeries; finished: boolean } | null;
    if (!saved || !result) return "unsaved";
    if (result.finished) finishedRef.current = true;
    setSeries(result.series);
    return result.finished ? "series-finished" : "next-game";
  }

  /** GO NEXT GAME: ecranul de rezultate se închide (salvat, ca reîncărcarea să ducă în draftul jocului următor). */
  function dismissResults() {
    setSeries((prev) => (prev && prev.pendingResultsGame != null ? { ...prev, pendingResultsGame: null } : prev));
  }

  useEffect(() => {
    if (!series || !currentGame || !currentStep) return;
    if (currentStep.side !== aiSide) return;

    const timeout = window.setTimeout(() => {
      const choice = getAiChoice(series, currentGame, currentStep, draftSave);
      if (!choice) return;

      setSeries((prev) => {
        if (!prev) return prev;
        const game = getCurrentGame(prev);
        if (!game) return prev;

        let nextGame = commitActionToGame(
          recordBotFocus(game, prev, draftSave, currentStep),
          choice.championId,
          currentStep.side,
          currentStep.action,
          choice.projectedRole
        );
        const nextStep = getCurrentStep(nextGame);

        if (!nextStep && nextGame.picksBlue.length === 5 && nextGame.picksRed.length === 5) {
          nextGame = resolveFinishedDraftAssignments(nextGame, prev, draftSave);
        }

        return {
          ...prev,
          games: prev.games.map((entry) => (entry.number === game.number ? nextGame : entry)),
        };
      });
    }, 450);

    return () => window.clearTimeout(timeout);
  }, [series, currentGame, currentStep, aiSide, draftSave]);

  return {
    draftSave,
    series,
    setSeries,
    currentGame,
    currentStep,
    userSide,
    aiSide,
    blueTeam,
    redTeam,
    unavailableChampionIds,
    blueLockedChampionIds,
    redLockedChampionIds,
    blueWins,
    redWins,
    isUserTurn,
    allPicksCompleted,
    canSwapRoles,
    readyDisabled,
    commitAction,
    swapRoles,
    finishCurrentGame,
    dismissResults,
    alreadyPlayed,
  };
}
