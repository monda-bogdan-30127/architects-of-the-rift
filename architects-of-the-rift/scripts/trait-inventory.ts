// PLAYER_TRAITS §1.4 — inventarul trait-urilor de jucător: distribuția pe trait, rol și regiune (manual vs derivat),
// titularii fiecărei echipe cu trait-urile lor și Team Fit, plus cazurile-limită pe familii. Include și familiile încă
// inactive (fără efecte, ascunse în UI), ca să le vedem înainte de commit-ul cu efecte. Doar raportează.
//
//   npx tsx scripts/trait-inventory.ts [--out scripts/.calibration/trait-inventory.md] [--snapshot before.json] [--before before.json]
//
// TRAITS_FROM_POOL §8: --snapshot scrie trait-urile tuturor (plus biblioteca de test cu jucători creați) într-un JSON;
// --before compară cu un astfel de instantaneu (cine își schimbă trait-urile, cu poolPct / usagePct / meciuri).

import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname } from "path";
import { getBaselinePlayers, players } from "@/app/data/players";
import { playerProfileOverrides } from "@/app/data/playerProfileOverrides";
import { teams } from "@/app/data/teams";
import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import { PLAYER_TRAIT_IDS, PLAYER_TRAIT_INFO, isTraitAllowedOnRole, type PlayerTraitId } from "@/app/types/playerTraits";
import {
  DRAFT_TRAIT_DERIVATION,
  JUNGLE_SIDE_DERIVATION_LABEL,
  MACRO_TRAIT_DERIVATION,
  SHOTCALLER_DERIVATION_LABEL,
  TRAIT_DERIVATION,
  VERSATILE_MIN_GAMES,
  assignPlayerTraits,
  assignPlayerTraitsAgainstReference,
  computeTeamFit,
  effectiveChampionCount,
  getResourceBreakdowns,
  poolGameCount,
  signatureConcentration,
  type TraitOverride,
} from "@/app/utils/playerTraitUtils";
// Grade-urile (signature_player) se înregistrează la încărcarea lui championMasteryUtils.
import "@/app/utils/championMasteryUtils";
import { ACTIVE_TRAIT_FAMILIES } from "@/app/types/playerTraits";
import { parseArgs } from "./draftHarness";
import { buildTestCustomDefinitions, buildTestCustomPlayers, strongChampionCount } from "./customTestLibrary";

const { named } = parseArgs(process.argv.slice(2));
const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const teamById = new Map(teams.map((team) => [team.id, team]));
const regionOf = (player: Player) => teamById.get(player.teamId)?.region ?? "—";
const regions = [...new Set(players.map(regionOf))].sort();
const pct = (count: number, total: number) => (total ? `${((count / total) * 100).toFixed(0)}%` : "—");
const traitLabel = (player: Player) =>
  player.traits.length
    ? player.traits.map((trait) => `${PLAYER_TRAIT_INFO[trait.id].label}${trait.intensity === 2 ? " ●" : ""}${trait.source === "manual" ? " (m)" : ""}`).join(", ")
    : "—";

// ─── Distribuția ─────────────────────────────────────────────────────────────
const lines: string[] = [`# Inventar trait-uri de jucător (${players.length} jucători)`, ""];
lines.push("● = intensity 2 · (m) = manual (playerProfileOverrides), restul derivate · [inactiv] = familie fără efecte încă (ascunsă în UI).", "");

lines.push(
  "## Distribuție",
  "",
  "Pe rol: cu trait / jucători pe rol (țintă pe rol, totală: manual + derivat). Manual = din playerProfileOverrides.",
  "",
  "| Trait | Familie | Total | Manual | Intensity 2 | " + ROLES.join(" | ") + " |",
  "|---|---|---|---|---|" + ROLES.map(() => "---|").join(""),
);
const shareOf = (id: PlayerTraitId): Partial<Record<Role, number>> => {
  if (id in TRAIT_DERIVATION) return TRAIT_DERIVATION[id as keyof typeof TRAIT_DERIVATION].share;
  const rule = DRAFT_TRAIT_DERIVATION[id] ?? MACRO_TRAIT_DERIVATION[id];
  if (!rule) return {};
  if (typeof rule.share !== "number") return rule.share;
  const share = rule.share;
  return Object.fromEntries(ROLES.filter((role) => isTraitAllowedOnRole(id, role)).map((role) => [role, share]));
};
for (const id of PLAYER_TRAIT_IDS) {
  const withTrait = players.filter((player) => player.traits.some((trait) => trait.id === id));
  const share = shareOf(id);
  const family = PLAYER_TRAIT_INFO[id].family;
  const byRole = ROLES.map((role) => {
    if (!isTraitAllowedOnRole(id, role)) return "—";
    const total = players.filter((player) => player.role === role).length;
    const count = withTrait.filter((player) => player.role === role).length;
    return `${count}/${total} (${pct(count, total)}${share[role] ? `, țintă ${Math.round(share[role]! * 100)}%` : ""})`;
  });
  lines.push(
    `| ${PLAYER_TRAIT_INFO[id].label} | ${family}${ACTIVE_TRAIT_FAMILIES.includes(family) ? "" : " [inactiv]"} | ${withTrait.length} | ${withTrait.filter((p) => p.traits.some((t) => t.id === id && t.source === "manual")).length} | ${withTrait.filter((p) => p.traits.some((t) => t.id === id && t.intensity === 2)).length} | ${byRole.join(" | ")} |`,
  );
}
lines.push("", "| Regiune | Jucători | " + PLAYER_TRAIT_IDS.map((id) => PLAYER_TRAIT_INFO[id].label).join(" | ") + " |", "|---|---|" + PLAYER_TRAIT_IDS.map(() => "---|").join(""));
for (const region of regions) {
  const list = players.filter((player) => regionOf(player) === region);
  const count = (id: PlayerTraitId) => list.filter((player) => player.traits.some((trait) => trait.id === id)).length;
  lines.push(`| ${region} | ${list.length} | ${PLAYER_TRAIT_IDS.map(count).join(" | ")} |`);
}
lines.push(
  "",
  "Reguli: " +
    [
      ...Object.entries(TRAIT_DERIVATION).map(([id, rule]) => `${id}: percentila carryResourceUsage, ${rule.filterLabel}`),
      ...Object.entries(DRAFT_TRAIT_DERIVATION).map(([id, rule]) => `${id}: ${rule!.label}`),
      `shotcaller: ${SHOTCALLER_DERIVATION_LABEL}`,
      ...Object.entries(MACRO_TRAIT_DERIVATION).map(([id, rule]) => `${id}: ${rule!.label}`),
      `topside_jungler / botside_jungler: ${JUNGLE_SIDE_DERIVATION_LABEL}`,
    ].join("; ") +
    ". Intensity 2: treimea de sus a celor cu trait-ul pe rol. Cel mult un trait derivat din familia Draft și unul din Macro pe jucător.",
);
const traitCount = players.map((player) => player.traits.length);
lines.push("", `Trait-uri pe jucător: ${[0, 1, 2, 3].map((n) => `${n}: ${traitCount.filter((count) => count === n).length}`).join(" · ")}`);

// ─── Pe echipă: titularii (rosterul de bază) și Team Fit ─────────────────────
const rosterOf = (teamId: string) => {
  const roster: Partial<Record<Role, string>> = {};
  for (const player of players) if (player.teamId === teamId && !roster[player.role]) roster[player.role] = player.id;
  return roster;
};
const playersById = new Map(players.map((player) => [player.id, player]));
const manyHogs: string[] = [];
const noResourceTraits: string[] = [];
const noHog: string[] = [];
const noLowResource: string[] = [];
lines.push("", "## Pe echipă (titularii)", "", "| Echipă | Top | Jungle | Mid | ADC | Support | Team Fit |", "|---|---|---|---|---|---|---|");
for (const team of [...teams].sort((a, b) => a.region.localeCompare(b.region) || a.sortOrder - b.sortOrder)) {
  const roster = rosterOf(team.id);
  const fit = computeTeamFit(roster, undefined, { includeInactive: true });
  const cell = (role: Role) => {
    const player = roster[role] ? playersById.get(roster[role]!) : undefined;
    return player ? `${player.name}: ${traitLabel(player)}` : "—";
  };
  if (fit.hogs.length >= 3) manyHogs.push(`${team.abbreviation} (${fit.hogs.length})`);
  if (fit.hogs.length === 0 && fit.weakside.length === 0 && fit.enablers.length === 0) noResourceTraits.push(team.abbreviation);
  if (fit.hogs.length === 0) noHog.push(team.abbreviation);
  if (fit.weakside.length === 0 && fit.enablers.length === 0) noLowResource.push(team.abbreviation);
  lines.push(`| ${team.abbreviation} (${team.region}) | ${ROLES.map(cell).join(" | ")} | ${[...fit.warnings.map((w) => `⚠ ${w}`), ...fit.notes].join("<br>")} |`);
}
lines.push(
  "",
  `Echipe cu ≥ 3 Resource Hog titulari (${manyHogs.length}): ${manyHogs.join(", ") || "—"}`,
  "",
  `Echipe fără niciun trait de resurse (${noResourceTraits.length}): ${noResourceTraits.join(", ") || "—"}`,
  "",
  `Echipe fără Resource Hog (${noHog.length}): ${noHog.join(", ") || "—"}`,
  "",
  `Echipe fără Weakside Ready și fără Enabler (${noLowResource.length}): ${noLowResource.join(", ") || "—"}`,
  "",
);

// ─── Cazuri-limită, faza 2 (Draft & Series) ───────────────────────────────────
const teamsWith = (id: PlayerTraitId, min: number) =>
  teams.filter((team) => {
    const roster = rosterOf(team.id);
    return Object.values(roster).filter((playerId) => playersById.get(playerId!)?.traits.some((trait) => trait.id === id)).length >= min;
  }).map((team) => team.abbreviation);
lines.push(
  "## Cazuri-limită, Draft & Series",
  "",
  `≥ 2 Counter-Pick Specialist: ${teamsWith("counter_specialist", 2).join(", ") || "—"}`,
  "",
  `≥ 2 Needs Setup: ${teamsWith("needs_setup", 2).join(", ") || "—"}`,
  "",
  `≥ 3 Signature Player: ${teamsWith("signature_player", 3).join(", ") || "—"}`,
  "",
  `≥ 2 Fast Starter: ${teamsWith("fast_starter", 2).join(", ") || "—"} · ≥ 2 Series Adapter: ${teamsWith("series_adapter", 2).join(", ") || "—"}`,
  "",
);

// ─── Cazuri-limită, faza 3 (Macro) ───────────────────────────────────────────
const macroCounts = teams.map((team) => {
  const starters = Object.values(rosterOf(team.id)).map((playerId) => playersById.get(playerId!)!);
  const withMacro = (id: PlayerTraitId) => starters.filter((player) => player.traits.some((trait) => trait.id === id));
  return { team, shotcallers: withMacro("shotcaller"), followers: withMacro("follower") };
});
const shotcallerHistogram = [0, 1, 2, 3].map(
  (n) => `${n === 3 ? "3+" : n}: ${macroCounts.filter((entry) => (n === 3 ? entry.shotcallers.length >= 3 : entry.shotcallers.length === n)).length}`,
);
const playerList = (list: Player[]) => list.map((player) => `${player.name} (${player.role})`).join(", ");
const noShotcaller = macroCounts.filter((entry) => entry.shotcallers.length === 0);
const manyShotcallers = macroCounts.filter((entry) => entry.shotcallers.length >= 2);
lines.push(
  "## Cazuri-limită, Macro",
  "",
  `Echipe după numărul de Shotcaller titulari: ${shotcallerHistogram.join(" · ")} (din ${teams.length})`,
  "",
  `Fără Shotcaller (${noShotcaller.length}): ${noShotcaller.map((entry) => entry.team.abbreviation).join(", ") || "—"}`,
  "",
  `≥ 2 Shotcaller (${manyShotcallers.length}): ${manyShotcallers.map((entry) => `${entry.team.abbreviation} (${playerList(entry.shotcallers)})`).join("; ") || "—"}`,
  "",
  `Jungleri: ${(["topside_jungler", "botside_jungler"] as PlayerTraitId[])
    .map((id) => {
      const list = teams.flatMap((team) => {
        const jungler = playersById.get(rosterOf(team.id).jungle ?? "");
        return jungler?.traits.some((trait) => trait.id === id) ? [`${jungler.name} (${team.abbreviation})`] : [];
      });
      return `${PLAYER_TRAIT_INFO[id].label} ${list.length}: ${list.join(", ") || "—"}`;
    })
    .join(" · ")}`,
  "",
  `Jungleri fără parte a hărții: ${teams.flatMap((team) => {
    const jungler = playersById.get(rosterOf(team.id).jungle ?? "");
    return jungler && !jungler.traits.some((trait) => trait.id === "topside_jungler" || trait.id === "botside_jungler") ? [`${jungler.name} (${team.abbreviation})`] : [];
  }).join(", ") || "—"}`,
  "",
  `1 Shotcaller + ≥ 2 Follower (ierarhie clară): ${macroCounts.filter((entry) => entry.shotcallers.length === 1 && entry.followers.length >= 2).map((entry) => entry.team.abbreviation).join(", ") || "—"}`,
  "",
);

// ─── TRAITS_FROM_POOL §8: instantaneul și comparația înainte / după ───────────
type SnapshotTrait = { id: PlayerTraitId; intensity: 1 | 2; source: string };
type Snapshot = { players: Record<string, { name: string; role: Role; teamId: string; traits: SnapshotTrait[] }>; custom: Record<string, { name: string; role: Role; teamId: string; traits: SnapshotTrait[] }> };
const traitsOf = (player: Player): SnapshotTrait[] => player.traits.map((trait) => ({ id: trait.id, intensity: trait.intensity, source: trait.source }));
const customDefinitions = buildTestCustomDefinitions();
const customLibrary = buildTestCustomPlayers(customDefinitions);
const snapshotOf = (): Snapshot => ({
  players: Object.fromEntries(players.map((player) => [player.id, { name: player.name, role: player.role, teamId: player.teamId, traits: traitsOf(player) }])),
  custom: Object.fromEntries(customLibrary.map((player) => [player.id, { name: player.name, role: player.role, teamId: player.teamId, traits: traitsOf(player) }])),
});
if (named.snapshot) {
  mkdirSync(dirname(named.snapshot), { recursive: true });
  writeFileSync(named.snapshot, JSON.stringify(snapshotOf(), null, 1));
}

const baseline = getBaselinePlayers() as Player[];
const freeAgentList = players.filter((player) => player.teamId === "free-agent");
const breakdown = new Map([...getResourceBreakdowns(baseline, baseline), ...getResourceBreakdowns(baseline, freeAgentList)]);
const customBreakdown = getResourceBreakdowns(baseline, customLibrary);
const fmtTraits = (list: SnapshotTrait[]) =>
  list.length ? list.map((trait) => `${PLAYER_TRAIT_INFO[trait.id]?.label ?? trait.id}${trait.intensity === 2 ? " ●" : ""}${trait.source === "manual" ? " (m)" : trait.source === "fallback" ? " (r)" : ""}`).join(", ") : "—";
const resourceCell = (id: string) => {
  const entry = breakdown.get(id) ?? customBreakdown.get(id);
  if (!entry) return "—";
  const source = entry.poolSource === "games" ? `${entry.games} meciuri` : entry.poolSource === "grades" ? `note${entry.games ? ` (${entry.games} meciuri)` : ""}` : "fără date";
  return `${entry.poolPct.toFixed(2)} / ${entry.usagePct.toFixed(2)} → ${entry.resourceScore.toFixed(2)} · ${source}`;
};
const traitKey = (list: SnapshotTrait[]) => list.map((trait) => `${trait.id}:${trait.intensity}:${trait.source}`).sort().join(",");

/** Contrafactual: trait-urile recalculate cu `overrides` și (opțional) fără o regulă de derivare; restaurează după. */
function counterfactual(nextOverrides: Record<string, TraitOverride | undefined>, dropDraftRule?: PlayerTraitId): Map<string, SnapshotTrait[]> {
  const rules = DRAFT_TRAIT_DERIVATION as Record<string, unknown>;
  const dropped = dropDraftRule ? rules[dropDraftRule] : undefined;
  if (dropDraftRule) delete rules[dropDraftRule];
  assignPlayerTraits(baseline, nextOverrides);
  assignPlayerTraitsAgainstReference(freeAgentList, baseline, nextOverrides);
  const result = new Map(players.map((player) => [player.id, traitsOf(player)]));
  if (dropDraftRule) rules[dropDraftRule] = dropped;
  assignPlayerTraits(baseline, playerProfileOverrides);
  assignPlayerTraitsAgainstReference(freeAgentList, baseline, playerProfileOverrides);
  return result;
}

const rankPct = (values: number[], own: number) => (values.filter((value) => value < own).length + (values.filter((value) => value === own).length - 1) / 2) / Math.max(1, values.length - 1);
const pool: string[] = ["", "# TRAITS_FROM_POOL (commit 2)", ""];
pool.push(
  "Resurse: `poolPct / usagePct → resourceScore` (0.6 × pool + 0.4 × usage), cu sursa pool-ului (meciuri ≥ 40, altfel note, altfel 0.5). (m) = manual, (r) = de rezervă (§5), ● = intensity 2.",
  "",
);
const before: Snapshot | null = named.before ? JSON.parse(readFileSync(named.before, "utf8")) : null;
if (before) {
  const changed = (list: Player[]) => list.filter((player) => before.players[player.id] && traitKey(before.players[player.id].traits) !== traitKey(traitsOf(player)));
  for (const [label, list] of [
    ["Jucătorii din echipe", baseline],
    ["Agenții liberi", freeAgentList],
  ] as const) {
    const rows = changed([...list]).sort((a, b) => a.teamId.localeCompare(b.teamId) || ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
    pool.push(`## ${label}: ${rows.length} își schimbă trait-urile (din ${list.length})`, "", "| Jucător | Echipă | Rol | Înainte | După | Resurse |", "|---|---|---|---|---|---|");
    for (const player of rows) {
      const gradesOnly = breakdown.get(player.id)?.poolSource !== "games" ? " ✎" : "";
      pool.push(`| ${player.name}${gradesOnly} | ${player.teamId} | ${player.role} | ${fmtTraits(before.players[player.id].traits)} | ${fmtTraits(traitsOf(player))} | ${resourceCell(player.id)} |`);
    }
    pool.push("", "✎ = poolPct din note (sub 40 de meciuri sau fără date).", "");
  }

  // Bilanțul pe trait.
  pool.push("## Pe trait: câți pierd / primesc (toți jucătorii)", "", "| Trait | Pierd | Primesc |", "|---|---|---|");
  for (const id of PLAYER_TRAIT_IDS) {
    const lost = players.filter((player) => before.players[player.id]?.traits.some((trait) => trait.id === id) && !player.traits.some((trait) => trait.id === id));
    const gained = players.filter((player) => !before.players[player.id]?.traits.some((trait) => trait.id === id) && player.traits.some((trait) => trait.id === id));
    if (!lost.length && !gained.length) continue;
    const names = (list: Player[]) => list.map((player) => `${player.name}${player.teamId === "free-agent" ? " (FA)" : ""}`).join(", ") || "—";
    pool.push(`| ${PLAYER_TRAIT_INFO[id].label} | ${lost.length}: ${names(lost)} | ${gained.length}: ${names(gained)} |`);
  }
  pool.push("");

  // needs_setup: cine pierde și ce primește.
  const lostSetup = players.filter((player) => before.players[player.id]?.traits.some((trait) => trait.id === "needs_setup") && !player.traits.some((trait) => trait.id === "needs_setup"));
  pool.push(`## Needs Setup: ${lostSetup.length} îl pierd`, "", "| Jucător | Rol | Mecanică (percentila în rol) | resourceScore | Primește în loc |", "|---|---|---|---|---|");
  for (const player of lostSetup) {
    const inRole = baseline.filter((entry) => entry.role === player.role);
    const mech = inRole.includes(player) ? rankPct(inRole.map((entry) => entry.advancedProfile.primary.mechanics), player.advancedProfile.primary.mechanics) : null;
    pool.push(`| ${player.name}${player.teamId === "free-agent" ? " (FA)" : ""} | ${player.role} | ${mech === null ? "—" : Math.round(mech * 100)} | ${breakdown.get(player.id)?.resourceScore.toFixed(2)} | ${fmtTraits(traitsOf(player))} |`);
  }
  pool.push("");
}

// Needs Setup și Self-Sufficient acum: mecanica titularilor.
for (const id of ["needs_setup", "self_sufficient"] as PlayerTraitId[]) {
  const holders = baseline.filter((player) => player.traits.some((trait) => trait.id === id));
  const mech = holders.map((player) => {
    const inRole = baseline.filter((entry) => entry.role === player.role);
    return { player, pct: rankPct(inRole.map((entry) => entry.advancedProfile.primary.mechanics), player.advancedProfile.primary.mechanics) };
  });
  pool.push(
    `## ${PLAYER_TRAIT_INFO[id].label} acum (jucătorii din echipe): ${holders.length}, percentila mecanicii în rol min ${Math.round(Math.min(...mech.map((m) => m.pct)) * 100)} / mediană ${Math.round(mech.map((m) => m.pct).sort((a, b) => a - b)[Math.floor(mech.length / 2)] * 100)} / max ${Math.round(Math.max(...mech.map((m) => m.pct)) * 100)}`,
    "",
    mech.sort((a, b) => b.pct - a.pct).map(({ player, pct }) => `${player.name} (${player.role}, ${Math.round(pct * 100)})`).join(", "),
    "",
  );
}

// Versatile: cine îl are și cine pierde alt trait de draft din cauza lui.
const withoutVersatile = counterfactual(playerProfileOverrides, "versatile");
const versatileHolders = players.filter((player) => player.traits.some((trait) => trait.id === "versatile"));
pool.push(`## Versatile: ${versatileHolders.length} jucători (cota 8% pe rol, minimum ${VERSATILE_MIN_GAMES} de meciuri)`, "", "| Rol | Jucători (campioni efectivi, meciuri) |", "|---|---|");
for (const role of ROLES) {
  const list = versatileHolders.filter((player) => player.role === role).sort((a, b) => (effectiveChampionCount(b) ?? 0) - (effectiveChampionCount(a) ?? 0));
  pool.push(`| ${role} | ${list.map((player) => `${player.name}${player.teamId === "free-agent" ? " (FA)" : ""}${player.traits.find((trait) => trait.id === "versatile")?.source === "fallback" ? " (r)" : ""} (${effectiveChampionCount(player)?.toFixed(1)}, ${poolGameCount(player)})`).join(", ") || "—"} |`);
}
const displaced = versatileHolders.flatMap((player) => {
  const other = (withoutVersatile.get(player.id) ?? []).filter((trait) => PLAYER_TRAIT_INFO[trait.id].family === "draft" && !player.traits.some((own) => own.id === trait.id));
  return other.length ? [`${player.name} (${fmtTraits(other)})`] : [];
});
pool.push("", `Pierd alt trait de draft din cauza lui Versatile (${displaced.length}): ${displaced.join(", ") || "—"}`, "");

// §5: trait-urile de rezervă.
const fallbacks = players.filter((player) => player.traits.some((trait) => trait.source === "fallback"));
const overrideFallback = (player: Player) => playerProfileOverrides[player.id]?.fallbackTrait;
pool.push(`## Trait-uri de rezervă (§5): ${fallbacks.length} jucători`, "", "| Jucător | Echipă | Rol | Trait | Din |", "|---|---|---|---|---|");
for (const player of fallbacks.sort((a, b) => a.teamId.localeCompare(b.teamId))) {
  const trait = player.traits.find((entry) => entry.source === "fallback")!;
  pool.push(`| ${player.name} | ${player.teamId} | ${player.role} | ${PLAYER_TRAIT_INFO[trait.id].label} | ${overrideFallback(player) === trait.id ? "fallbackTrait" : "percentila cea mai mare"} |`);
}
const unusedFallbacks = players.filter((player) => overrideFallback(player) && !player.traits.some((trait) => trait.source === "fallback"));
pool.push("", `fallbackTrait nefolosit (jucătorul are deja un trait) (${unusedFallbacks.length}): ${unusedFallbacks.map((player) => `${player.name} (${overrideFallback(player)}; are ${fmtTraits(traitsOf(player))})`).join(", ") || "—"}`, "");
const noTrait = players.filter((player) => !player.traits.length);
const noTraitCustom = customLibrary.filter((player) => !player.traits.length);
pool.push(`**Fără niciun trait: ${noTrait.length} jucători, ${noTraitCustom.length} jucători creați** (ținta: 0).`, "");

// §9: Kiin, Doran, Breathe.
const freedOverrides: Record<string, TraitOverride | undefined> = { ...playerProfileOverrides };
for (const id of ["kiin", "doran", "breathe"]) freedOverrides[id] = { ...playerProfileOverrides[id], traits: [], noDerivedTraits: [] };
const freed = counterfactual(freedOverrides);
pool.push("## §9: Kiin, Doran și Breathe (manual weakside_ready)", "", "| Jucător | Acum | Fără override-ul manual | Resurse |", "|---|---|---|---|");
for (const id of ["kiin", "doran", "breathe"]) {
  const player = players.find((entry) => entry.id === id)!;
  pool.push(`| ${player.name} | ${fmtTraits(traitsOf(player))} | ${fmtTraits(freed.get(id) ?? [])} | ${resourceCell(id)} |`);
}
pool.push("");

// Jucătorii creați (biblioteca de test).
const signatureBar = (role: Role) => {
  const values = baseline.filter((player) => player.role === role).map((player) => signatureConcentration(player)).filter((value): value is number => value !== null);
  return values;
};
const customRows = customLibrary.map((player, index) => {
  const values = signatureBar(player.role);
  const own = signatureConcentration(player) ?? 0;
  const pct = values.filter((value) => value < own).length / Math.max(1, values.length) + values.filter((value) => value === own).length / 2 / Math.max(1, values.length);
  return { player, definition: customDefinitions[index], pct };
});
const customSignature = customRows.filter((row) => row.player.traits.some((trait) => trait.id === "signature_player"));
const beforeCustomSignature = before ? Object.values(before.custom).filter((entry) => entry.traits.some((trait) => trait.id === "signature_player")).length : null;
pool.push(
  `## Jucătorii creați (biblioteca de test: ${customLibrary.length}, 5–8 campioni la B sau mai bun, fără meciuri)`,
  "",
  `Signature Player: **${customSignature.length} din ${customLibrary.length}**${beforeCustomSignature !== null ? ` (înainte: ${beforeCustomSignature})` : ""}. TRAITS_FROM_POOL §10.1: fără meciuri, doar manual (CUSTOMIZE); concentrarea peste percentila 75 a rolului ar fi dat ${customRows.filter((row) => row.pct > 0.75).length} din ${customLibrary.length}.`,
  "",
  "| Jucător | Rol | Campioni B+ | Concentrarea (percentila față de rol) | Înainte | Acum | Resurse |",
  "|---|---|---|---|---|---|---|",
);
for (const { player, definition, pct } of customRows) {
  pool.push(`| ${player.name} | ${player.role} | ${strongChampionCount(definition)} | ${Math.round(pct * 100)} | ${before ? fmtTraits(before.custom[player.id]?.traits ?? []) : "—"} | ${fmtTraits(traitsOf(player))} | ${resourceCell(player.id)} |`);
}
const realSignature = baseline.filter((player) => player.traits.some((trait) => trait.id === "signature_player"));
pool.push("", `Pentru comparație: Signature Player la jucătorii din echipe: ${realSignature.length} din ${baseline.length} (${pct(realSignature.length, baseline.length)}).`, "");
lines.push(...pool);

const markdown = lines.join("\n");
console.log(markdown);
if (named.out) {
  mkdirSync(dirname(named.out), { recursive: true });
  writeFileSync(named.out, markdown);
}
