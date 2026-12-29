"use client";

import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import InfoTip from "@/components/ui/InfoTip";
import SetupLayout from "@/components/ui/SetupLayout";
import useSetupChoices from "@/app/hooks/useSetupChoices";
import {
  DEFAULT_SETUP_CHOICES,
  GAME_PRESETS,
  matchPreset,
  writeSetupChoices,
  type SetupChoices,
} from "@/app/utils/gameSettings";
import { setTipsEnabled } from "@/app/utils/onboardingStorage";

// GAME_SETUP §1: setările carierei, înainte de regiune. Alegerile stau în sessionStorage (Back le păstrează) și se
// blochează în salvare la READY / START.

/**
 * Opțiunile care nu sunt încă în joc nu apar (GAME_SETUP §10: fiecare intră cu pasul ei). Un grup cu o singură
 * opțiune disponibilă nu se afișează, iar un preset apare doar dacă toate alegerile lui sunt disponibile.
 */
const AVAILABLE = { hard: true, current: true, budgetOff: true, custom: true, leagueEditor: true };

type Option<T> = { value: T; label: string; description: string; available: boolean };

type GroupKey = "draftDetail" | "team" | "rosterMode" | "budget" | "leagueRosters";

type Group<K extends GroupKey> = {
  key: K;
  title: string;
  /** Termenul din glosar („ⓘ” lângă titlu). */
  term?: string;
  options: Option<SetupChoices[K]>[];
  /** Un link lângă titlu (LEAGUE_EDITOR §C.1: Player Creator). */
  link?: { label: string; href: string };
};

const DRAFT_GROUP: Group<"draftDetail"> = {
  key: "draftDetail",
  title: "Draft detail",
  term: "draft-detail",
  options: [
    { value: "medium", label: "Medium", description: "Full champion details in the draft: what each pick offers, needs and counters.", available: true },
    { value: "hard", label: "Hard", description: "Only champion names and roles. You judge the picks; the post-game report shows what worked.", available: AVAILABLE.hard },
  ],
};

const TEAM_GROUP: Group<"team"> = {
  key: "team",
  title: "Team",
  term: "created-team",
  options: [
    { value: "existing", label: "Existing", description: "Take over one of the league's teams.", available: true },
    { value: "custom", label: "Create your own", description: "Found a new team. It joins the league as an extra team.", available: AVAILABLE.custom },
  ],
};

const ROSTER_GROUP: Group<"rosterMode"> = {
  key: "rosterMode",
  title: "Roster",
  options: [
    { value: "draft", label: "Draft new", description: "Build your lineup from every player in the game.", available: true },
    { value: "current", label: "Current", description: "Start with the team's real lineup.", available: AVAILABLE.current },
  ],
};

const BUDGET_GROUP: Group<"budget"> = {
  key: "budget",
  title: "Budget",
  term: "roster-points",
  options: [
    { value: true, label: "On", description: "Your roster must fit the region's roster-point budget.", available: true },
    { value: false, label: "Off", description: "No roster-point limit for your team. The import limit still applies.", available: AVAILABLE.budgetOff },
  ],
};

// LEAGUE_EDITOR §B.1: rosterele tuturor echipelor, reale sau editate înainte de sezon.
const LEAGUE_ROSTERS_GROUP: Group<"leagueRosters"> = {
  key: "leagueRosters",
  title: "League rosters",
  term: "league-rosters",
  link: { label: "Player Creator", href: "/player-creator?from=setup" },
  options: [
    { value: "real", label: "Real", description: "Every team starts with its real roster.", available: true },
    { value: "custom", label: "Custom", description: "Edit every team's roster before the season starts.", available: AVAILABLE.leagueEditor },
  ],
};

const isChoiceAvailable = (choices: SetupChoices) =>
  (choices.draftDetail === "medium" || AVAILABLE.hard) &&
  (choices.team === "existing" || AVAILABLE.custom) &&
  (choices.rosterMode === "draft" || AVAILABLE.current) &&
  (choices.budget || AVAILABLE.budgetOff) &&
  (choices.leagueRosters === "real" || AVAILABLE.leagueEditor);

const NO_CURRENT_ROSTER = "A new team has no current roster";

function OptionCard({
  label,
  description,
  selected,
  disabledReason,
  onSelect,
}: {
  label: string;
  description: string;
  selected: boolean;
  disabledReason?: string;
  onSelect: () => void;
}) {
  const disabled = Boolean(disabledReason);
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      className="flex flex-1 flex-col items-start gap-[2px] rounded-[12px] px-[14px] py-[8px] text-left transition-colors disabled:cursor-not-allowed"
      style={{
        background: selected ? "color-mix(in srgb, var(--primary) 10%, var(--bg-elevated))" : "var(--bg-elevated)",
        border: `1px solid ${selected ? "var(--primary)" : "var(--border-default)"}`,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <span className="label" style={{ color: selected ? "var(--primary)" : "var(--text-primary)", letterSpacing: "0.06em" }}>
        {label}
      </span>
      <span className="body-small" style={{ color: "var(--text-secondary)", lineHeight: 1.3 }}>
        {disabledReason ?? description}
      </span>
    </button>
  );
}

export default function NewGamePage() {
  const router = useRouter();
  const stored = useSetupChoices({ redirect: false });
  const choices = stored && isChoiceAvailable(stored) ? stored : DEFAULT_SETUP_CHOICES;
  const activePreset = matchPreset(choices);

  const update = (next: Partial<SetupChoices>) => {
    const merged: SetupChoices = { ...choices, ...next };
    // §1.1: Hard trece TIPS pe Off, Medium pe On; userul îl poate schimba după.
    if (next.draftDetail && next.draftDetail !== choices.draftDetail) merged.tips = next.draftDetail === "medium";
    // §1: echipa creată n-are roster curent.
    if (merged.team === "custom") merged.rosterMode = "draft";
    writeSetupChoices(merged);
  };

  const handleContinue = () => {
    writeSetupChoices(choices);
    setTipsEnabled(choices.tips);
    // LEAGUE_EDITOR §B.1: cu Custom, editorul de ligă vine înaintea regiunii.
    router.push(choices.leagueRosters === "custom" ? "/new-game/league-editor" : "/select-region");
  };

  const renderGroup = <K extends GroupKey>(group: Group<K>) => {
    const options = group.options.filter((option) => option.available);
    if (options.length < 2) return null;
    const term = group.term;
    return (
      <section key={group.key} className="flex flex-col gap-[4px]">
        <p className="label flex items-center gap-[6px]" style={{ color: "var(--text-muted)", letterSpacing: "0.12em" }}>
          {group.title}
          {term && <InfoTip term={term} size={12} />}
          {group.link && (
            <button
              type="button"
              onClick={() => router.push(group.link!.href)}
              className="label ml-auto"
              style={{ color: "var(--primary)", letterSpacing: "0.08em" }}
              data-setup-link={group.key}
            >
              {group.link.label} →
            </button>
          )}
        </p>
        <div className="flex flex-1 flex-col gap-[4px]">
          {options.map((option) => (
            <OptionCard
              key={String(option.value)}
              label={option.label}
              description={option.description}
              selected={choices[group.key] === option.value}
              disabledReason={group.key === "rosterMode" && option.value === "current" && choices.team === "custom" ? NO_CURRENT_ROSTER : undefined}
              onSelect={() => update({ [group.key]: option.value } as Partial<SetupChoices>)}
            />
          ))}
        </div>
      </section>
    );
  };

  const presets = GAME_PRESETS.filter((preset) => isChoiceAvailable(preset.choices));
  const groups = [renderGroup(DRAFT_GROUP), renderGroup(TEAM_GROUP), renderGroup(ROSTER_GROUP), renderGroup(BUDGET_GROUP), renderGroup(LEAGUE_ROSTERS_GROUP)];

  return (
    <SetupLayout onBack={() => router.push("/")} title="Game Setup" contentGap={12} bottomInset={16}>
      {/* GAME_SETUP R2: totul, cu CONTINUE, încape la 1280×720 (gap-uri mai mici, Tips și CONTINUE pe același rând). */}
      <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-[10px]" data-game-setup>
        <section className="flex flex-col gap-[4px]">
          <div className="flex items-baseline justify-between">
            <p className="label flex items-center gap-[6px]" style={{ color: "var(--text-muted)", letterSpacing: "0.12em" }}>
              Preset
              <InfoTip term="game-setup" size={12} />
            </p>
            {!activePreset && (
              <span className="label" style={{ color: "var(--text-highlight)", letterSpacing: "0.12em" }} data-preset-custom>
                Custom
              </span>
            )}
          </div>
          <div className="grid gap-[12px]" style={{ gridTemplateColumns: `repeat(${presets.length}, minmax(0, 1fr))` }}>
            {presets.map((preset) => (
              <OptionCard
                key={preset.id}
                label={preset.label}
                description={preset.description}
                selected={activePreset === preset.id}
                onSelect={() => writeSetupChoices(preset.choices)}
              />
            ))}
          </div>
        </section>

        {/* LEAGUE_EDITOR §B.1: cele cinci grupuri pe trei coloane (opțiunile una sub alta), Tips și CONTINUE în a
            șasea celulă: totul încape la 1280×720. */}
        <div className="grid grid-cols-3 gap-x-[24px] gap-y-[10px]">
          {groups}
          <div className="flex flex-col justify-end gap-[10px]">
            <section className="flex items-center justify-between gap-[12px] rounded-[12px] px-[14px] py-[10px]" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-default)" }}>
              <div className="flex flex-col gap-[2px]">
                <span className="label" style={{ color: "var(--text-primary)", letterSpacing: "0.06em" }}>
                  Tips
                </span>
                <span className="body-small" style={{ color: "var(--text-secondary)", lineHeight: 1.35 }}>
                  On-screen guides in your first season. Show them again from Help.
                </span>
              </div>
              <div className="flex shrink-0 gap-[4px] rounded-[8px] p-[3px]" style={{ background: "var(--bg-surface)" }} role="radiogroup" aria-label="Tips">
                {[true, false].map((value) => (
                  <button
                    key={String(value)}
                    type="button"
                    role="radio"
                    aria-checked={choices.tips === value}
                    onClick={() => update({ tips: value })}
                    className="label rounded-[6px] px-[12px] py-[6px] transition-colors"
                    style={{
                      letterSpacing: "0.06em",
                      background: choices.tips === value ? "var(--primary)" : "transparent",
                      color: choices.tips === value ? "#000" : "var(--text-secondary)",
                    }}
                  >
                    {value ? "On" : "Off"}
                  </button>
                ))}
              </div>
            </section>
            <div className="flex items-center justify-between gap-[12px]">
              <p className="body-small" style={{ color: "var(--text-muted)" }}>
                These settings can&apos;t be changed later.
              </p>
              <Button onClick={handleContinue} className="w-[160px] shrink-0">
                CONTINUE
              </Button>
            </div>
          </div>
        </div>
      </div>
    </SetupLayout>
  );
}
