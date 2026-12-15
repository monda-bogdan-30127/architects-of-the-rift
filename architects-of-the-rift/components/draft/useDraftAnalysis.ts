// CLEANUP §7 — calculele derivate ale paginii de draft (mutate din page.tsx, neschimbate): sloturile și rolurile
// pentru analiză, identitatea și atributele, hover-ul (preview, matchup-uri, trait-uri), jucătorul pentru mastery,
// sloturile off-role. Memoizarea (doar jucătorul pentru mastery) are aceleași dependențe ca în pagină.

import { useMemo } from "react";
import { players } from "@/app/data/players";
import type { useDraftEngine } from "@/app/hooks/useDraftEngine";
import { getOpenRolesForPickedChampions, getPreferredRolesForChampion, mapPicksToRoleOrder } from "@/app/draft-engine/draftRoleResolver";
import { getChampionMatchupsVs, getIdentitySummary, getPickPreview, getTeamAttributes } from "@/app/draft-engine/draftInsights";
import type { Side } from "@/app/draft-engine/draftTypes";
import type { Role } from "@/app/types/champion";
import { ROLE_ORDER, getAnalysisRoles, getChampionById, getPreviewBans, getSlotAssignments, getTeamRosterFromSources } from "./draftPageUtils";

/** FEEDBACK_FIXES §7.3: campionul din hover (grilă / sloturi). */
export type DraftHover = { championId: string; side: Side; rect: DOMRect };
/** FEEDBACK_FIXES §8: meniul de click dreapta. */
export type DraftContextMenu = { championId: string; x: number; y: number };

type Engine = ReturnType<typeof useDraftEngine>;

export function useDraftAnalysis({
  draftSave, series, currentGame, currentStep, userSide, blueTeam, redTeam, isUserTurn, allPicksCompleted,
  roleFilter, selectedChampionId, hovered, contextMenu,
}: Pick<Engine, "draftSave" | "series" | "currentGame" | "currentStep" | "userSide" | "blueTeam" | "redTeam" | "isUserTurn" | "allPicksCompleted"> & {
  roleFilter: Role | "all";
  selectedChampionId: string | null;
  hovered: DraftHover | null;
  contextMenu: DraftContextMenu | null;
}) {
  // ── Mastery overlay: resolve which player's mastery to show ───────────────
  const masteryPlayer = useMemo(() => {
    if (roleFilter === "all" || !currentStep || !blueTeam || !redTeam) return null;
    const role = roleFilter as Role;
    const isBan = currentStep.action === "ban";
    const relevantTeam = isBan
      ? (userSide === "blue" ? redTeam : blueTeam)
      : (userSide === "blue" ? blueTeam : redTeam);
    const roster = getTeamRosterFromSources({ team: relevantTeam, save: draftSave });
    const playerId = roster[role];
    if (!playerId) return null;
    const player = players.find((p) => p.id === playerId);
    return player ?? null;
  }, [roleFilter, currentStep, userSide, blueTeam, redTeam, draftSave]);

  if (!series || !currentGame || !blueTeam || !redTeam) return null;

  const rosterBlue = getTeamRosterFromSources({ team: blueTeam, save: draftSave });
  const rosterRed = getTeamRosterFromSources({ team: redTeam, save: draftSave });
  // §3.1: sloturile (afișare) în ordinea pick-urilor până la ultimul pick; rolurile probabile doar pentru calcule.
  const swapStage = allPicksCompleted && !currentStep;
  const currentAssignmentsBlue = getSlotAssignments(currentGame.assignmentsBlue, currentGame.picksBlue, swapStage);
  const currentAssignmentsRed = getSlotAssignments(currentGame.assignmentsRed, currentGame.picksRed, swapStage);
  const analysisBlue = swapStage ? currentAssignmentsBlue : getAnalysisRoles(currentGame.picksBlue, rosterBlue, currentGame.pickRolesBlue);
  const analysisRed = swapStage ? currentAssignmentsRed : getAnalysisRoles(currentGame.picksRed, rosterRed, currentGame.pickRolesRed);

  // ROSTERS_SCOUTING §4: scouting-ul adversarului în prima fază de ban-uri (panou închis implicit, doar afișare).
  const scoutedTeam = userSide === "blue" ? redTeam : blueTeam;

  const previewAssignmentsBlue = selectedChampionId && isUserTurn && currentStep?.action === "pick" && currentStep.side === "blue"
    ? mapPicksToRoleOrder([...currentGame.picksBlue, selectedChampionId])
    : currentAssignmentsBlue;

  const previewAssignmentsRed = selectedChampionId && isUserTurn && currentStep?.action === "pick" && currentStep.side === "red"
    ? mapPicksToRoleOrder([...currentGame.picksRed, selectedChampionId])
    : currentAssignmentsRed;

  const previewBans = getPreviewBans(currentGame, currentStep, selectedChampionId, userSide, isUserTurn);
  // FEEDBACK_FIXES §9: avertismentul F / D doar după toate cele 10 pick-uri (etapa de asignare, înainte de
  // confirmare): până atunci flex-urile pot schimba rolurile. Se recalculează după fiecare swap.
  const showMasteryWarnings = swapStage;
  // §3.3: campionii userului pe un rol care nu e în `roles` lor (după aranjamentul real din sloturi).
  const userSlots = userSide === "blue" ? currentAssignmentsBlue : currentAssignmentsRed;
  const offRoleSlots = swapStage
    ? ROLE_ORDER.flatMap((role) => {
        const champion = userSlots[role] ? getChampionById(userSlots[role]!) : null;
        return champion && !champion.roles.includes(role) ? [champion.name] : [];
      })
    : [];

  // §7.1 / §7.2: identitatea și atributele fiecărei echipe (informație publică pentru ambele).
  const identityBlue = getIdentitySummary(currentGame.picksBlue, analysisBlue);
  const identityRed = getIdentitySummary(currentGame.picksRed, analysisRed);
  const attributesBlue = getTeamAttributes(currentGame.picksBlue, currentGame.picksRed);
  const attributesRed = getTeamAttributes(currentGame.picksRed, currentGame.picksBlue);

  // §7.3: hover — preview dacă e rândul userului la pick, matchup-uri contra pick-urilor adversarului.
  const hoveredChampion = hovered ? getChampionById(hovered.championId) ?? null : null;
  const hoverPreview = (() => {
    if (!hoveredChampion || !hovered || hovered.side !== userSide || !isUserTurn || currentStep?.action !== "pick") return null;
    const ownPicks = userSide === "blue" ? currentGame.picksBlue : currentGame.picksRed;
    if (ownPicks.includes(hoveredChampion.id)) return null;
    const roster = userSide === "blue" ? rosterBlue : rosterRed;
    const pickRoles = userSide === "blue" ? currentGame.pickRolesBlue : currentGame.pickRolesRed;
    return getPickPreview(ownPicks, hoveredChampion.id, getAnalysisRoles([...ownPicks, hoveredChampion.id], roster, pickRoles));
  })();
  // PLAYER_TRAITS §1.5 pct. 4: la hover pe un campion (rândul userului, pick), trait-urile jucătorului de pe rolul
  // proiectat se colorează după el (preview).
  const traitPreview = (() => {
    if (!hoveredChampion || !hovered || hovered.side !== userSide || !isUserTurn || currentStep?.action !== "pick") return null;
    const ownPicks = userSide === "blue" ? currentGame.picksBlue : currentGame.picksRed;
    if (ownPicks.includes(hoveredChampion.id)) return null;
    const roster = userSide === "blue" ? rosterBlue : rosterRed;
    const pickRoles = userSide === "blue" ? currentGame.pickRolesBlue : currentGame.pickRolesRed;
    const roles = getAnalysisRoles([...ownPicks, hoveredChampion.id], roster, pickRoles);
    const role = ROLE_ORDER.find((entry) => roles[entry] === hoveredChampion.id);
    return role ? { role, championId: hoveredChampion.id } : null;
  })();
  const contextChampion = contextMenu ? getChampionById(contextMenu.championId) ?? null : null;
  const userTeam = userSide === "blue" ? blueTeam : redTeam;
  const enemyTeam = userSide === "blue" ? redTeam : blueTeam;
  // PLAYTEST_1_FIXES §3.2: matchup-urile de linie doar pe rolurile pe care campionul le poate juca în echipa lui
  // (deja ales → rolul din sloturi; candidat → rolurile lui încă libere, primul cel proiectat). Rolul inamicului e
  // sigur în etapa de swap sau dacă are un singur rol; altfel linia spune „(if Rumble goes top)”.
  const matchupRolesFor = (championId: string, side: Side): Role[] => {
    const champion = getChampionById(championId);
    if (!champion) return [];
    const picks = side === "blue" ? currentGame.picksBlue : currentGame.picksRed;
    const analysis = side === "blue" ? analysisBlue : analysisRed;
    const assigned = ROLE_ORDER.find((role) => analysis[role] === championId);
    if (assigned) return [assigned];
    const roster = side === "blue" ? rosterBlue : rosterRed;
    const pickRoles = side === "blue" ? currentGame.pickRolesBlue : currentGame.pickRolesRed;
    const open = getOpenRolesForPickedChampions(picks, roster, pickRoles);
    const projected = getPreferredRolesForChampion(picks, championId, roster, pickRoles)[0];
    const possible = champion.roles.filter((role) => open.includes(role));
    if (!possible.length) return projected ? [projected] : champion.roles;
    return projected && possible.includes(projected) ? [projected, ...possible.filter((role) => role !== projected)] : possible;
  };
  const isRoleCertain = (championId: string) => swapStage || (getChampionById(championId)?.roles.length ?? 1) <= 1;

  const contextMatchups = contextChampion
    ? getChampionMatchupsVs(contextChampion, userSide === "blue" ? analysisRed : analysisBlue, matchupRolesFor(contextChampion.id, userSide), isRoleCertain)
    : [];

  const hoverMatchups = hoveredChampion && hovered
    ? getChampionMatchupsVs(hoveredChampion, hovered.side === "blue" ? analysisRed : analysisBlue, matchupRolesFor(hoveredChampion.id, hovered.side), isRoleCertain)
    : [];

  return {
    masteryPlayer, rosterBlue, rosterRed, scoutedTeam, previewAssignmentsBlue, previewAssignmentsRed, previewBans,
    showMasteryWarnings, offRoleSlots, identityBlue, identityRed, attributesBlue, attributesRed,
    hoveredChampion, hoverPreview, traitPreview, contextChampion, userTeam, enemyTeam, contextMatchups, hoverMatchups,
  };
}
