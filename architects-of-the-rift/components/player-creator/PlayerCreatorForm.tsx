"use client";

// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.2 — formularul Player Creator: numele, rolul, naționalitatea (cu residency),
// poza, stats-urile (slidere 10–99; valoarea reală obținută prin căutare — seed + corecții pe primare — se vede lângă), masteries pe
// campioni și trait-urile automate, live.

import CoachMarks from "@/components/ui/CoachMarks";
import Image from "next/image";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import PlayerPortrait from "@/components/ui/PlayerPortrait";
import NationalityFlags from "@/components/ui/NationalityFlags";
import TraitCustomizer from "@/components/player-creator/TraitCustomizer";
import { champions } from "@/app/data/champions";
import { players as staticPlayers } from "@/app/data/players";
import { LEAGUE_REGIONS, getCountryName, getRegionCountryCodes, isValidCountryCode, type LeagueRegion } from "@/app/data/regions";
import { calculateOverall } from "@/app/utils/playerUtils";
import { processImageFile } from "@/app/utils/customTeamLogo";
import { getPhaseStrengthOf } from "@/app/draft-engine/matchSimulationUtils";
import { STAT_KEYS, searchProfile } from "@/app/utils/customPlayerSeed";
import {
  GRADES,
  MIN_ROLE_CHAMPIONS,
  NAME_MAX,
  PHOTO_MAX_CHARS,
  PHOTO_SIDE,
  ROLE_ORDER,
  STAT_MAX,
  STAT_MIN,
  buildCustomPlayer,
  deriveCustomPlayerTraits,
  masteryPool,
  roleChampionCount,
  sortedMasteries,
  validateCustomPlayer,
  type CustomGrade,
  type CustomPlayerDefinition,
} from "@/app/utils/customPlayers";
import type { Role } from "@/app/types/champion";
import type { PlayerStats } from "@/app/types/player";
import type { PlayerTraitId } from "@/app/types/playerTraits";
import { sanitizeManualTraits } from "@/app/utils/customPlayerTraits";

const ROLE_LABELS: Record<Role, string> = { top: "TOP", jungle: "JGL", mid: "MID", adc: "ADC", support: "SUP" };
const STAT_LABELS: Record<(typeof STAT_KEYS)[number], string> = {
  mec: "Mechanics",
  mac: "Macro",
  tfg: "Teamfighting",
  clt: "Clutch",
  con: "Consistency",
  iq: "Game IQ",
};
const GRADE_COLORS: Record<CustomGrade, string> = {
  SS: "#F4C542",
  S: "#F59E0B",
  A: "#10E4F9",
  B: "#2ECC71",
  C: "#9CA3AF",
  D: "#6B7280",
};

/** Codurile de țară: cele ale jucătorilor și cele din regula de import, după nume. */
const COUNTRY_CODES = [...new Set([...staticPlayers.flatMap((player) => player.nationalities), ...getRegionCountryCodes()])]
  .filter(isValidCountryCode)
  .sort((a, b) => getCountryName(a).localeCompare(getCountryName(b)));

const sectionTitle = (text: string) => (
  <p className="label" style={{ color: "var(--text-muted)", letterSpacing: "0.12em" }}>
    {text}
  </p>
);

const fieldStyle = { background: "var(--bg-surface)", color: "var(--text-primary)", border: "1px solid var(--border-default)" } as const;

function Chip({ active, onClick, children, title }: { active: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className="label rounded-[6px] px-[10px] py-[5px]"
      style={{ fontSize: 11, background: active ? "var(--primary)" : "var(--bg-surface)", color: active ? "#000" : "var(--text-secondary)" }}
    >
      {children}
    </button>
  );
}

const PHASES = ["early", "mid", "late"] as const;
const PREVIEW_ID = "custom-preview";

export type PlayerCreatorFormProps = {
  initial: CustomPlayerDefinition;
  initialPhoto: string | null;
  library: readonly CustomPlayerDefinition[];
  isNew: boolean;
  onCancel: () => void;
  /** false = nu s-a putut salva (memoria plină). */
  onSave: (definition: CustomPlayerDefinition, photo: string | null) => boolean;
};

export default function PlayerCreatorForm({ initial, initialPhoto, library, isNew, onCancel, onSave }: PlayerCreatorFormProps) {
  const [name, setName] = useState(initial.name);
  const [role, setRole] = useState<Role>(initial.role);
  const [nationalities, setNationalities] = useState<string[]>(initial.nationalities);
  const [residency, setResidency] = useState<LeagueRegion[]>(initial.residentRegions ?? []);
  const [targetStats, setTargetStats] = useState<PlayerStats>(initial.targetStats);
  const [masteries, setMasteries] = useState<Record<string, CustomGrade>>(initial.masteries);
  const [manualTraits, setManualTraits] = useState<PlayerTraitId[] | undefined>(initial.manualTraits);
  const [photo, setPhoto] = useState<string | null>(initialPhoto);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [brush, setBrush] = useState<CustomGrade | null>("A");
  const [championRole, setChampionRole] = useState<Role | null>(initial.role);
  const [search, setSearch] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  // Căutarea de seed și trait-urile rulează pe valorile amânate: sliderele rămân fluide.
  const deferredRole = useDeferredValue(role);
  const deferredStats = useDeferredValue(targetStats);
  const deferredMasteries = useDeferredValue(masteries);
  const derived = useMemo(() => {
    const result = searchProfile(deferredRole, masteryPool(deferredMasteries), deferredStats);
    // Id-ul de previzualizare: gradele înregistrate aici nu ating jucătorul cu același id dintr-o carieră în curs.
    const definition: CustomPlayerDefinition = {
      ...initial,
      id: PREVIEW_ID,
      role: deferredRole,
      masteries: deferredMasteries,
      targetStats: deferredStats,
      seed: result.seed,
      primaryAdjustments: result.primaryAdjustments,
    };
    const player = buildCustomPlayer(definition);
    const traits = deriveCustomPlayerTraits(player);
    return { seed: result.seed, primaryAdjustments: result.primaryAdjustments, stats: player.stats, ovr: calculateOverall(player.stats), rosterPoints: player.rosterPoints, traits, phases: PHASES.map((phase) => getPhaseStrengthOf(player, phase, deferredRole)) };
  }, [deferredRole, deferredStats, deferredMasteries, initial]);
  const stale = deferredRole !== role || deferredStats !== targetStats || deferredMasteries !== masteries;

  const definition: CustomPlayerDefinition = {
    ...initial,
    name: name.trim(),
    role,
    nationalities: nationalities.filter(Boolean),
    ...(residency.length ? { residentRegions: residency } : { residentRegions: undefined }),
    targetStats,
    masteries,
    seed: derived.seed,
    primaryAdjustments: derived.primaryAdjustments,
    // §C.4: lista manuală se curăță pe rolul ales (un trait nepermis pe rol cade).
    manualTraits: manualTraits ? sanitizeManualTraits(role, manualTraits) : undefined,
  };
  const problems = validateCustomPlayer(definition, library);
  const unreachable = STAT_KEYS.filter((key) => Math.abs(derived.stats[key] - targetStats[key]) > 1);
  const roleCount = roleChampionCount(role, masteries);

  const handlePhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    try {
      setPhoto(await processImageFile(file, { sides: [PHOTO_SIDE, 112, 96], maxChars: PHOTO_MAX_CHARS, square: true, tooDetailed: "Try a simpler photo." }));
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "The image could not be read.");
    }
  };

  const handleSave = () => {
    if (problems.length || stale) return;
    if (!onSave(definition, photo)) setSaveError("Storage is full: the player could not be saved.");
  };

  const paint = (championId: string) => {
    setMasteries((current) => {
      const next = { ...current };
      if (brush === null || current[championId] === brush) delete next[championId];
      else next[championId] = brush;
      return next;
    });
  };

  const shownChampions = useMemo(() => {
    const query = search.trim().toLowerCase();
    return champions
      .filter((champion) => !championRole || champion.roles.includes(championRole))
      .filter((champion) => !query || champion.name.toLowerCase().includes(query))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [search, championRole]);

  const graded = sortedMasteries(masteries);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[12px]" data-player-form>
      <CoachMarks tip="player-creator" />
      <div className="flex min-h-0 flex-1 gap-[16px]">
        {/* ── Identitatea ─────────────────────────────────────────────── */}
        <section className="flex w-[300px] shrink-0 flex-col gap-[8px] overflow-y-auto pr-[4px]">
          <div className="flex items-center gap-[12px]">
            <div className="relative h-[96px] w-[96px] shrink-0 overflow-hidden rounded-[10px]" style={{ border: "1px solid var(--border-default)" }}>
              <PlayerPortrait src={photo ?? undefined} name={name || "?"} initialsSize={30} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            </div>
            <div className="flex flex-col gap-[6px]">
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(event) => void handlePhoto(event.target.files?.[0])} />
              <Button variant="secondary" onClick={() => fileInput.current?.click()}>
                {photo ? "CHANGE PHOTO" : "UPLOAD PHOTO"}
              </Button>
              {photo && (
                <button type="button" className="label text-left" style={{ fontSize: 10, color: "var(--text-secondary)" }} onClick={() => setPhoto(null)}>
                  REMOVE PHOTO
                </button>
              )}
              <span className="body-small" style={{ color: photoError ? "var(--danger)" : "var(--text-muted)", fontSize: 11 }}>
                {photoError ?? "PNG, JPG, WebP or SVG, up to 5 MB."}
              </span>
            </div>
          </div>

          <label className="flex flex-col gap-[4px]">
            {sectionTitle("Name")}
            <input
              value={name}
              maxLength={NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              placeholder="Player name"
              className="body rounded-[8px] px-[10px] py-[6px]"
              style={fieldStyle}
              data-field="name"
            />
          </label>

          <div className="flex flex-col gap-[4px]">
            {sectionTitle("Role")}
            <div className="flex flex-wrap gap-[4px]">
              {ROLE_ORDER.map((entry) => (
                <Chip
                  key={entry}
                  active={role === entry}
                  onClick={() => {
                    setRole(entry);
                    setChampionRole(entry);
                  }}
                >
                  {ROLE_LABELS[entry]}
                </Chip>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-[4px]">
            {sectionTitle("Nationality")}
            {[0, 1].map((index) => (
              <div key={index} className="flex items-center gap-[8px]">
                <span style={{ width: 22 }}>{nationalities[index] ? <NationalityFlags codes={[nationalities[index]]} /> : null}</span>
                <select
                  value={nationalities[index] ?? ""}
                  onChange={(event) => {
                    const next = [...nationalities];
                    next[index] = event.target.value;
                    setNationalities(next.filter(Boolean).filter((code, i, all) => all.indexOf(code) === i));
                  }}
                  disabled={index === 1 && !nationalities[0]}
                  className="body-small flex-1 rounded-[6px] px-[8px] py-[4px]"
                  style={fieldStyle}
                  aria-label={index === 0 ? "Nationality" : "Second nationality"}
                >
                  <option value="">{index === 0 ? "Choose a country" : "No second nationality"}</option>
                  {COUNTRY_CODES.map((code) => (
                    <option key={code} value={code}>
                      {getCountryName(code)}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-[4px]">
              <span className="body-small" style={{ color: "var(--text-secondary)", fontSize: 11 }} title="A resident is not an import in that league">
                Resident in
              </span>
              {LEAGUE_REGIONS.map((region) => (
                <Chip
                  key={region}
                  active={residency.includes(region)}
                  title="A resident is not an import in that league"
                  onClick={() => setResidency((current) => (current.includes(region) ? current.filter((entry) => entry !== region) : [...current, region]))}
                >
                  {region.toUpperCase()}
                </Chip>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-[6px] rounded-[10px] p-[10px]" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-default)", opacity: stale ? 0.6 : 1 }} data-coach="creator-summary">
            <div className="flex items-baseline gap-[8px]">
              <span className="label" style={{ color: "var(--text-muted)", fontSize: 10 }}>OVR</span>
              <span className="h3" style={{ color: "var(--text-primary)" }} data-live-ovr>{derived.ovr}</span>
              <span className="label" style={{ color: "var(--text-muted)", fontSize: 10 }}>RP</span>
              <span className="h3" style={{ color: "var(--text-primary)" }} data-live-rp>{derived.rosterPoints}</span>
              {/* §C.2b: puterea reală în meci, pe faze, pe rolul ales: la un profil dezechilibrat OVR-ul rezumă imperfect. */}
              <span className="ml-auto flex items-baseline gap-[6px]" title="Match strength in each game phase for this role (0–10)." data-live-phases>
                {PHASES.map((phase, i) => (
                  <span key={phase} className="flex items-baseline gap-[3px]">
                    <span className="label" style={{ color: "var(--text-muted)", fontSize: 9 }}>{phase.toUpperCase()}</span>
                    <span className="body-small" style={{ color: "var(--text-primary)", fontWeight: 600 }}>{derived.phases[i].toFixed(1)}</span>
                  </span>
                ))}
              </span>
            </div>
            <TraitCustomizer role={role} autoTraits={derived.traits} manual={definition.manualTraits} onChange={setManualTraits} />
          </div>
        </section>

        {/* ── Stats ───────────────────────────────────────────────────── */}
        <section className="flex w-[300px] shrink-0 flex-col gap-[10px] overflow-y-auto pr-[4px]" data-coach="creator-stats">
          {sectionTitle("Stats")}
          {STAT_KEYS.map((key) => {
            const actual = derived.stats[key];
            const off = Math.abs(actual - targetStats[key]) > 1;
            return (
              <label key={key} className="flex flex-col gap-[2px]" data-stat={key}>
                <span className="flex items-baseline justify-between">
                  <span className="body-small" style={{ color: "var(--text-primary)" }}>{STAT_LABELS[key]}</span>
                  <span className="body-small" style={{ color: "var(--text-secondary)" }}>
                    <span className="label" style={{ color: "var(--text-primary)" }}>{targetStats[key]}</span>
                    {off && (
                      <span style={{ color: "var(--warning)", marginLeft: 6 }} title="The closest value this combination can reach">
                        → {actual}
                      </span>
                    )}
                  </span>
                </span>
                <input
                  type="range"
                  min={STAT_MIN}
                  max={STAT_MAX}
                  value={targetStats[key]}
                  onChange={(event) => setTargetStats((current) => ({ ...current, [key]: Number(event.target.value) }))}
                  style={{ accentColor: "var(--primary)" }}
                />
              </label>
            );
          })}
          <p className="body-small" style={{ color: unreachable.length ? "var(--warning)" : "var(--text-muted)", fontSize: 11 }}>
            {unreachable.length
              ? "Some values can't be reached together: the arrow shows what the player will have."
              : "Every stat is reached within 1 point."}
          </p>
          {unreachable.length > 0 && (
            <Button variant="secondary" onClick={() => setTargetStats({ ...derived.stats })}>
              USE REACHED VALUES
            </Button>
          )}
        </section>

        {/* ── Masteries ───────────────────────────────────────────────── */}
        <section className="flex min-w-0 flex-1 flex-col gap-[8px]">
          <div className="flex items-baseline justify-between">
            {sectionTitle("Champion masteries")}
            <span className="body-small" style={{ color: roleCount >= MIN_ROLE_CHAMPIONS ? "var(--success)" : "var(--warning)" }} data-role-count>
              {ROLE_LABELS[role]} at B or better: {roleCount}/{MIN_ROLE_CHAMPIONS}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-[4px]">
            <span className="body-small" style={{ color: "var(--text-secondary)", fontSize: 11 }}>Grade</span>
            {GRADES.map((grade) => (
              <button
                key={grade}
                type="button"
                onClick={() => setBrush(grade)}
                aria-pressed={brush === grade}
                className="label rounded-[6px] px-[9px] py-[4px]"
                style={{
                  fontSize: 11,
                  color: brush === grade ? "#000" : GRADE_COLORS[grade],
                  background: brush === grade ? GRADE_COLORS[grade] : "var(--bg-surface)",
                }}
              >
                {grade}
              </button>
            ))}
            <Chip active={brush === null} onClick={() => setBrush(null)}>CLEAR</Chip>
            <span className="body-small" style={{ color: "var(--text-muted)", fontSize: 11 }}>then click champions</span>
          </div>
          <div className="flex flex-wrap items-center gap-[4px]">
            {[null, ...ROLE_ORDER].map((entry) => (
              <Chip key={entry ?? "all"} active={championRole === entry} onClick={() => setChampionRole(entry)}>
                {entry ? ROLE_LABELS[entry] : "ALL"}
              </Chip>
            ))}
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search"
              className="body-small ml-auto w-[140px] rounded-[6px] px-[8px] py-[4px]"
              style={fieldStyle}
            />
          </div>
          {graded.length > 0 && (
            <div className="flex flex-wrap gap-[4px]" data-graded>
              {graded.map(([championId, grade]) => (
                <span key={championId} className="body-small rounded-[4px] px-[6px] py-[1px]" style={{ fontSize: 11, background: "var(--bg-surface)", color: "var(--text-secondary)" }}>
                  <b style={{ color: GRADE_COLORS[grade] }}>{grade}</b> {champions.find((champion) => champion.id === championId)?.name ?? championId}
                </span>
              ))}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="grid gap-[6px]" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(64px, 1fr))" }}>
              {shownChampions.map((champion) => {
                const grade = masteries[champion.id];
                return (
                  <button
                    key={champion.id}
                    type="button"
                    onClick={() => paint(champion.id)}
                    title={`${champion.name}${grade ? ` · ${grade}` : ""}`}
                    className="flex flex-col items-center gap-[2px] rounded-[6px] p-[3px]"
                    style={{ background: grade ? "color-mix(in srgb, var(--primary) 8%, var(--bg-elevated))" : "var(--bg-elevated)", outline: grade ? `1px solid ${GRADE_COLORS[grade]}` : "none" }}
                    data-champion={champion.id}
                  >
                    <span className="relative block h-[44px] w-[44px] overflow-hidden rounded-[4px]">
                      <Image src={champion.image || "/pictures/champion-thumbnail-placeholder.png"} alt="" fill sizes="44px" style={{ objectFit: "cover", opacity: grade ? 1 : 0.55 }} />
                      {grade && (
                        <span className="label absolute bottom-0 right-0 rounded-tl-[4px] px-[3px]" style={{ fontSize: 10, background: GRADE_COLORS[grade], color: "#000" }}>
                          {grade}
                        </span>
                      )}
                    </span>
                    <span className="w-full truncate text-center" style={{ fontSize: 9, color: "var(--text-secondary)" }}>{champion.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      <div className="flex items-center justify-end gap-[16px]">
        <p className="body-small flex-1 text-right" style={{ color: problems.length || saveError ? "var(--danger)" : "var(--text-muted)" }} data-form-problems>
          {saveError ?? problems[0] ?? (isNew ? "The player joins every new career as a free agent." : "Changes apply to new careers.")}
        </p>
        <Button variant="secondary" onClick={onCancel}>
          CANCEL
        </Button>
        <Button onClick={handleSave} disabled={problems.length > 0 || stale} className="w-[160px]">
          SAVE PLAYER
        </Button>
      </div>
    </div>
  );
}
