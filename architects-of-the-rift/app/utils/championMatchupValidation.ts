// ─── utils/championMatchupValidation.ts ─────────────────────────────────────
//
// Validează datele pe rol din `champion.roleData` (fișierele din app/data/champions/;
// DRAFT_REWORK §6, MATCHUP_LEVEL_PHASE §8). Rulează:
//   npm run validate:matchups
//
// Fișierele au doar `goodVs`; `weakVs` e generat de `championMatchups.ts`.
// Structura se verifică pe datele explicite; derivările imposibile vin din
// `championMatchups.ts` (același cod care le folosește în joc), iar
// contradicțiile (A goodVs B și B goodVs A în aceeași fază) se verifică pe
// listele efective: permis doar lane + late.
// ─────────────────────────────────────────────────────────────────────────────

import { champions as defaultChampions } from "../data/champions";
import {
  getMatchupDerivationIssues,
  getRoleMatchups,
  relationAppliesToEnemyRole,
} from "../draft-engine/championMatchups";
import { MATCHUP_LEVELS, MATCHUP_PHASES, isMatchupLevel, isMatchupPhase } from "../draft-engine/matchupGrades";
import { getChampionStatsForRole } from "../draft-engine/championRoleStatsSystem";
import { getBadSynergyIssues, isBadSynergyLevel } from "../draft-engine/badSynergy";
import { COMP_ATTRIBUTE_ORDER } from "../types/compAttributes";
import { isChampionTag } from "../types/championTags";
import type {
  Champion,
  ChampionRoleData,
  MatchupLevel,
  MatchupPhase,
  MatchupRelation,
  Role,
} from "../types/champion";

export type MatchupIssueSeverity = "error" | "warning";

export interface MatchupValidationIssue {
  severity: MatchupIssueSeverity;
  key: string;
  message: string;
}

/** Câte relații în fiecare celulă level × phase. */
export type LevelPhaseCounts = Record<MatchupLevel, Record<MatchupPhase, number>>;

export interface MatchupValidationResult {
  issues: MatchupValidationIssue[];
  errorCount: number;
  warningCount: number;
  ok: boolean;
  /** Per rol: relațiile efective (explicit + derivat) pe level × phase. */
  levelPhaseCountsByRole: Record<Role, { goodVs: LevelPhaseCounts; weakVs: LevelPhaseCounts }>;
  /** Totalul relațiilor scrise explicit în fișiere. */
  explicitRelationCount: number;
  /**
   * Toate perechile `mustWith` (direcționale): ancora:rol → partener; `reciprocal` =
   * partenerul are și el ancora în `mustWith` pe rolul complementar.
   */
  mustWithPairs: { anchor: string; partnerId: string; reciprocal: boolean }[];
  /** Toate anti-sinergiile (`badSynergyWith`), după `level` descrescător. */
  badSynergyPairs: { ownerId: string; partnerId: string; level: number; note: string }[];
  /** Acoperirea cu `profile` manual: per rol, plus lista celor fără, după `presence` descrescător. */
  profileCoverage: {
    byRole: Record<Role, { withProfile: number; total: number }>;
    missing: { key: string; presence: number }[];
  };
}

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
/** Listele efective (după derivare). */
const LISTS = ["goodVs", "weakVs"] as const;

const emptyCounts = (): LevelPhaseCounts =>
  Object.fromEntries(
    MATCHUP_LEVELS.map((level) => [level, Object.fromEntries(MATCHUP_PHASES.map((phase) => [phase, 0]))]),
  ) as LevelPhaseCounts;

/** FEEDBACK_FIXES §4.2: `note` apare în joc, deci se scrie în engleză. */
const ROMANIAN_DIACRITICS = /[ăâîșțşţĂÂÎȘȚŞŢ]/;
const isRomanianNote = (note: unknown) => typeof note === "string" && ROMANIAN_DIACRITICS.test(note);

function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as string[]).includes(value);
}

/** Există un rol inamic pe care se aplică ambele relații? */
function overlaps(a: MatchupRelation, b: MatchupRelation, ownRole: Role): boolean {
  return ROLES.some(
    (enemyRole) =>
      relationAppliesToEnemyRole(a, ownRole, enemyRole) && relationAppliesToEnemyRole(b, ownRole, enemyRole),
  );
}

export function validateChampionRoleMatchups(champions: Champion[] = defaultChampions): MatchupValidationResult {
  // Verificările pe listele efective (derivare) folosesc indexul din championMatchups,
  // construit din datele reale — rulează doar pentru ele.
  const isRealData = champions === defaultChampions;
  const issues: MatchupValidationIssue[] = [];
  const error = (key: string, message: string) => issues.push({ severity: "error", key, message });
  const warning = (key: string, message: string) => issues.push({ severity: "warning", key, message });
  const byId = new Map(champions.map((champion) => [champion.id, champion]));
  let explicitRelationCount = 0;
  const badSynergyPairs: MatchupValidationResult["badSynergyPairs"] = [];

  // ── roleData: exact cheile din `roles` ───────────────────────────────────
  for (const owner of champions) {
    const roleKeys = Object.keys(owner.roleData ?? {});
    for (const role of owner.roles) {
      if (!owner.roleData?.[role]) error(`${owner.id}:${role}`, `roleData nu are rolul ${role} din \`roles\``);
    }
    for (const roleKey of roleKeys) {
      if (!isRole(roleKey)) error(`${owner.id}:${roleKey}`, `roleData are o cheie invalidă "${roleKey}"`);
      else if (!owner.roles.includes(roleKey)) error(`${owner.id}:${roleKey}`, `roleData are rolul ${roleKey}, care nu e în \`roles\``);
    }
    for (const [roleKey, entry] of Object.entries(owner.roleData ?? {})) {
      if (entry && isRole(roleKey)) validateRoleEntry(owner, roleKey, entry);
    }
    validateBadSynergy(owner);
    validateAttributes(owner.id, owner);
    for (const [roleKey, entry] of Object.entries(owner.roleData ?? {})) {
      if (entry && isRole(roleKey) && owner.roles.includes(roleKey)) validateAttributes(`${owner.id}:${roleKey}`, entry);
    }
  }

  // ── badSynergyWith (global pe campion) ───────────────────────────────────
  function validateBadSynergy(owner: Champion) {
    const seen = new Set<string>();
    for (const relation of owner.badSynergyWith ?? []) {
      const label = `badSynergyWith ${relation.championId}`;
      const partner = byId.get(relation.championId);
      if (!partner) error(owner.id, `${label}: campion inexistent`);
      if (relation.championId === owner.id) error(owner.id, `${label}: self-reference`);
      const level: unknown = relation.level;
      if (!isBadSynergyLevel(level)) error(owner.id, `${label}: level ${String(level)} în afara 1..5`);
      if (typeof relation.note !== "string" || relation.note.trim() === "") error(owner.id, `${label}: lipsește \`note\` (motivul concret)`);
      if (isRomanianNote(relation.note)) warning(owner.id, `${label}: \`note\` în română (se afișează în joc: scrie-o în engleză)`);
      if (seen.has(relation.championId)) error(owner.id, `${label}: duplicat`);
      seen.add(relation.championId);
      const inSynergy =
        owner.synergyWith.some((entry) => entry.championId === relation.championId) ||
        Boolean(partner?.synergyWith.some((entry) => entry.championId === owner.id));
      if (inSynergy) error(owner.id, `${label}: perechea e și în synergyWith — alege una`);
      if (partner && relation.championId !== owner.id && isBadSynergyLevel(level)) {
        badSynergyPairs.push({ ownerId: owner.id, partnerId: relation.championId, level, note: relation.note });
      }
    }
  }

  // ── offers / needs / weaknesses (COMP_ATTRIBUTES_EXPANSION §1) ──────────
  // FRONTLINE_SIDELANE_NEEDS §3.2: aceleași reguli pentru listele globale și pentru override-urile din roleData
  // (key = id-ul campionului sau `id:rol`; o listă lipsă din override nu se verifică, înseamnă lista globală).
  function validateAttributes(key: string, owner: Pick<Champion, "offers" | "needs" | "weaknesses"> | Pick<ChampionRoleData, "offers" | "needs" | "weaknesses">) {
    const isAttribute = (value: unknown) => COMP_ATTRIBUTE_ORDER.includes(value as never);
    const inRange = (value: unknown, max: number) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;
    const lists = [
      { name: "offers", field: "type", scale: "strength", max: 5, entries: owner.offers ?? [] },
      { name: "needs", field: "type", scale: "priority", max: 3, entries: owner.needs ?? [] },
      { name: "weaknesses", field: "exposedTo", scale: "severity", max: 3, entries: owner.weaknesses ?? [] },
    ] as const;
    for (const list of lists) {
      const seen = new Set<string>();
      for (const item of list.entries as readonly Record<string, unknown>[]) {
        const attribute = item[list.field];
        if (!isAttribute(attribute)) error(key, `${list.name}: atribut necunoscut "${String(attribute)}"`);
        // DATA_BRIEF_FRONTLINE_NEEDS §4: `splitpush` e alias pentru `sideLanePressure` (în vector se adunau amândouă).
        if (attribute === "splitpush") error(key, `${list.name}: "splitpush" e alias, folosește "sideLanePressure"`);
        if (!inRange(item[list.scale], list.max)) error(key, `${list.name} ${String(attribute)}: ${list.scale} ${String(item[list.scale])} în afara 1..${list.max}`);
        if (seen.has(String(attribute))) warning(key, `${list.name} ${String(attribute)}: de două ori`);
        seen.add(String(attribute));
      }
    }
  }

  function validateRoleEntry(owner: Champion, role: Role, entry: ChampionRoleData) {
    const key = `${owner.id}:${role}`;

    // ── Tag-uri: vocabular fix (COMP_ATTRIBUTES_EXPANSION §5, types/championTags.ts) ──
    for (const tag of (entry.profile?.tags ?? []) as readonly unknown[]) {
      if (!isChampionTag(tag)) error(key, `profile.tags: tag necunoscut "${String(tag)}" (lista permisă: types/championTags.ts)`);
    }
    for (const tag of (owner.championTags ?? []) as readonly unknown[]) {
      if (!isChampionTag(tag)) error(owner.id, `championTags: tag necunoscut "${String(tag)}" (lista permisă: types/championTags.ts)`);
    }

    // ── resourceDemand (opțional, 1..5; lipsă = 3) ─────────────────────────
    if (entry.resourceDemand !== undefined && ![1, 2, 3, 4, 5].includes(entry.resourceDemand as number)) {
      error(key, `resourceDemand ${String(entry.resourceDemand)} în afara 1..5`);
    }

    // ── weakVs: nu se mai scrie (derivat din goodVs) ─────────────────────
    if ("weakVs" in entry) {
      const legacy: unknown = (entry as { weakVs?: unknown }).weakVs;
      const count = Array.isArray(legacy) ? legacy.length : 0;
      error(
        key,
        count
          ? `weakVs nu se mai scrie (e derivat): mută cele ${count} relații ca goodVs în fișierele adversarilor`
          : "weakVs nu se mai scrie (e derivat din goodVs): șterge câmpul",
      );
    }

    // ── Relațiile goodVs ───────────────────────────────────────────────────
    {
      const list = "goodVs";
      const seen = new Set<string>();
      for (const relation of entry.goodVs ?? []) {
        explicitRelationCount += 1;
        const label = `${list} ${relation.championId}`;
        if ("score" in relation) error(key, `${label}: \`score\` încă prezent (formatul vechi; folosește level + phase)`);
        const level: unknown = relation.level;
        const phase: unknown = relation.phase;
        if (level === undefined || level === null) error(key, `${label}: lipsește \`level\``);
        else if (!isMatchupLevel(level)) error(key, `${label}: level ${String(level)} în afara 1..3`);
        if (phase === undefined || phase === null) error(key, `${label}: lipsește \`phase\``);
        else if (!isMatchupPhase(phase)) error(key, `${label}: phase "${String(phase)}" invalid (lane / late / all)`);
        if (level === 1 && phase !== "all") warning(key, `${label}: level 1 cu phase "${String(phase)}" — rar are sens`);
        if (!byId.has(relation.championId)) error(key, `${label}: campion inexistent`);
        if (relation.championId === owner.id) error(key, `${label}: self-reference`);
        if (isRomanianNote(relation.note)) warning(key, `${label}: \`note\` în română (se afișează în joc: scrie-o în engleză)`);
        // PLAYTEST_1_FIXES §3.3: `scope: "team"` doar pe relațiile care contează în lupte (phase all / late).
        const scope: unknown = (relation as { scope?: unknown }).scope;
        if (scope !== undefined && scope !== "team") error(key, `${label}: scope "${String(scope)}" invalid (doar "team")`);
        if (scope === "team" && phase === "lane") error(key, `${label}: scope "team" doar cu phase all / late (nu lane)`);
        if (relation.vsRole !== undefined && !isRole(relation.vsRole)) {
          error(key, `${label}: vsRole invalid "${String(relation.vsRole)}"`);
        }
        const dedupeKey = `${relation.championId}|${relation.vsRole ?? ""}`;
        if (seen.has(dedupeKey)) error(key, `${label}: același adversar de două ori în aceeași listă`);
        seen.add(dedupeKey);
      }
    }

    // ── mustWith (opțional, direcțional) ───────────────────────────────────
    if (entry.mustWith && entry.mustWith.length === 0) error(key, "mustWith: [] explicit — lipsă = fără partener, șterge câmpul");
    const seenPartners = new Set<string>();
    for (const partnerId of entry.mustWith ?? []) {
      const partner = byId.get(partnerId);
      if (!partner) {
        error(key, `mustWith ${partnerId}: campion inexistent`);
        continue;
      }
      if (partnerId === owner.id) error(key, `mustWith ${partnerId}: self-reference`);
      if (seenPartners.has(partnerId)) error(key, `mustWith ${partnerId}: duplicat`);
      seenPartners.add(partnerId);

      if (role === "adc" && !partner.roles.includes("support")) {
        error(key, `mustWith ${partnerId}: partenerul unui adc trebuie să aibă rolul support`);
      } else if (role === "support" && !partner.roles.includes("adc")) {
        error(key, `mustWith ${partnerId}: partenerul unui support trebuie să aibă rolul adc`);
      } else if (role !== "adc" && role !== "support" && !partner.roles.some((partnerRole) => partnerRole !== role)) {
        warning(key, `mustWith ${partnerId}: partenerul nu are niciun rol diferit de ${role}`);
      }
    }

    // ── stats ──────────────────────────────────────────────────────────────
    if (entry.stats !== null && typeof entry.stats !== "object") error(key, "stats trebuie să fie null sau un obiect");

    // ── profile (opțional) ─────────────────────────────────────────────────
    if (entry.profile !== undefined) {
      if (!entry.profile || typeof entry.profile !== "object") {
        error(key, "profile trebuie să fie un obiect");
      } else {
        if ("role" in entry.profile) error(key, "profile.role nu se scrie: rolul vine din cheia din roleData");
        const walk = (value: unknown, path: string) => {
          if (typeof value === "number") {
            if (!Number.isFinite(value) || value < 0 || value > 10) error(key, `profile.${path} = ${value} în afara 0–10`);
          } else if (value && typeof value === "object") {
            for (const [child, childValue] of Object.entries(value)) walk(childValue, path ? `${path}.${child}` : child);
          }
        };
        walk(entry.profile, "");
      }
    }
  }

  // ── Derivări imposibile (din championMatchups) ─────────────────────────
  if (isRealData) {
    for (const issue of getMatchupDerivationIssues()) {
      issues.push({ severity: issue.level, key: issue.key, message: issue.message });
    }
    // Perechi badSynergyWith scrise în ambele fișiere (din indexul din badSynergy.ts).
    for (const issue of getBadSynergyIssues()) {
      issues.push({ severity: issue.level, key: issue.key, message: issue.message });
    }
  }

  // ── Contradicții: același inamic în goodVs și weakVs efectiv ─────────────
  // (A goodVs B și B goodVs A pe roluri care se întâlnesc) — permis doar lane + late.
  const levelPhaseCountsByRole = Object.fromEntries(
    ROLES.map((role) => [role, { goodVs: emptyCounts(), weakVs: emptyCounts() }]),
  ) as MatchupValidationResult["levelPhaseCountsByRole"];

  if (isRealData) {
    const isValid = (relation: MatchupRelation, ownerId: string) =>
      relation.championId !== ownerId && isMatchupLevel(relation.level) && isMatchupPhase(relation.phase);
    const reportedPairs = new Set<string>();
    for (const champion of champions) {
      for (const role of champion.roles) {
        const key = `${champion.id}:${role}`;
        const effective = getRoleMatchups(champion.id, role);
        for (const list of LISTS) {
          for (const relation of effective[list]) {
            if (isValid(relation, champion.id)) levelPhaseCountsByRole[role][list][relation.level][relation.phase] += 1;
          }
        }
        for (const good of effective.goodVs) {
          if (!isValid(good, champion.id)) continue;
          for (const weak of effective.weakVs) {
            if (!isValid(weak, champion.id)) continue;
            if (good.championId !== weak.championId || !overlaps(good, weak, role)) continue;
            // Derivarea oglindește conflictul pe partea cealaltă — raportează o singură dată.
            const pairKey = [champion.id, good.championId].sort().join("|") + `|${role}`;
            if (reportedPairs.has(pairKey)) continue;
            reportedPairs.add(pairKey);
            const phases = [good.phase, weak.phase].sort().join("+");
            if (phases !== "lane+late") {
              error(
                key,
                `contradicție: goodVs ${good.championId} (${good.phase}), dar ${good.championId}:${weak.vsRole ?? role} are goodVs ${champion.id} (${weak.phase}) — permis doar lane + late`,
              );
            }
          }
        }
      }
    }
  }

  // ── Perechile mustWith: reciproce sau într-un sens ───────────────────────
  const mustWithPairs: MatchupValidationResult["mustWithPairs"] = [];
  for (const champion of champions) {
    for (const [roleKey, entry] of Object.entries(champion.roleData ?? {})) {
      if (!entry || !isRole(roleKey)) continue;
      for (const partnerId of entry.mustWith ?? []) {
        const partner = byId.get(partnerId);
        const complementRoles: Role[] =
          roleKey === "adc" ? ["support"] : roleKey === "support" ? ["adc"] : ROLES.filter((other) => other !== roleKey);
        const reciprocal = complementRoles.some((other) =>
          (partner?.roleData?.[other]?.mustWith ?? []).includes(champion.id),
        );
        mustWithPairs.push({ anchor: `${champion.id}:${roleKey}`, partnerId, reciprocal });
      }
    }
  }

  // ── Acoperire profile manuale ────────────────────────────────────────────
  const byRole = Object.fromEntries(ROLES.map((role) => [role, { withProfile: 0, total: 0 }])) as MatchupValidationResult["profileCoverage"]["byRole"];
  const missing: { key: string; presence: number }[] = [];
  for (const champion of champions) {
    for (const role of champion.roles) {
      byRole[role].total += 1;
      if (champion.roleData?.[role]?.profile) byRole[role].withProfile += 1;
      else missing.push({ key: `${champion.id}:${role}`, presence: getChampionStatsForRole(champion, role).presence ?? 0 });
    }
  }
  missing.sort((a, b) => b.presence - a.presence || a.key.localeCompare(b.key));

  const errorCount = issues.filter((issue) => issue.severity === "error").length;
  const warningCount = issues.length - errorCount;
  return {
    issues,
    errorCount,
    warningCount,
    ok: errorCount === 0,
    levelPhaseCountsByRole,
    explicitRelationCount,
    mustWithPairs,
    badSynergyPairs: badSynergyPairs.sort((a, b) => b.level - a.level || a.ownerId.localeCompare(b.ownerId)),
    profileCoverage: { byRole, missing },
  };
}
