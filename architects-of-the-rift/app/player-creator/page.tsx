"use client";

// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.1 — biblioteca Player Creator: jucătorii creați (cel mult 24), cu CREATE, EDIT,
// DUPLICATE și DELETE. Se intră de pe ecranul de start și din Setup (`?from=setup`: Back duce înapoi acolo).

import InfoTip from "@/components/ui/InfoTip";
import { Suspense, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import SetupLayout from "@/components/ui/SetupLayout";
import PlayerPortrait from "@/components/ui/PlayerPortrait";
import NationalityFlags from "@/components/ui/NationalityFlags";
import TraitChip from "@/components/ui/TraitChip";
import PlayerCreatorForm from "@/components/player-creator/PlayerCreatorForm";
import { calculateOverall } from "@/app/utils/playerUtils";
import { readStorageItem } from "@/app/utils/safeStorage";
import { searchProfile } from "@/app/utils/customPlayerSeed";
import {
  CUSTOM_PLAYERS_KEY,
  CUSTOM_PLAYER_PHOTOS_KEY,
  MAX_CUSTOM_PLAYERS,
  NAME_MAX,
  buildCareerCustomPlayer,
  newCustomPlayerId,
  readCustomPlayerLibrary,
  readCustomPlayerPhotos,
  writeCustomPlayerLibrary,
  writeCustomPlayerPhoto,
  type CustomPlayerDefinition,
} from "@/app/utils/customPlayers";
import type { Role } from "@/app/types/champion";
import { isActiveTrait } from "@/app/types/playerTraits";

const ROLE_LABELS: Record<Role, string> = { top: "TOP", jungle: "JGL", mid: "MID", adc: "ADC", support: "SUP" };

// Biblioteca și pozele, citite din localStorage (fără server snapshot: pagina e doar în browser).
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const notify = () => listeners.forEach((listener) => listener());
const readRaw = () => `${readStorageItem(CUSTOM_PLAYERS_KEY) ?? ""}\u0000${readStorageItem(CUSTOM_PLAYER_PHOTOS_KEY) ?? ""}`;

/** Id-urile jucătorilor creați copiați în cariera curentă (nu se pot șterge). */
function usedInCareer(): Set<string> {
  try {
    const save = JSON.parse(readStorageItem("rift-draft-save") ?? "null") as { customPlayers?: { id?: string }[] } | null;
    return new Set((save?.customPlayers ?? []).map((entry) => entry.id).filter((id): id is string => typeof id === "string"));
  } catch {
    return new Set();
  }
}

function blankPlayer(): CustomPlayerDefinition {
  const targetStats = { mec: 75, mac: 75, tfg: 75, clt: 75, con: 75, iq: 75 };
  const { seed, primaryAdjustments } = searchProfile("mid", [], targetStats);
  return {
    id: newCustomPlayerId(),
    name: "",
    role: "mid",
    nationalities: [],
    targetStats,
    seed,
    primaryAdjustments,
    masteries: {},
    createdAt: Date.now(),
  };
}

/** Un nume liber pentru copie: „Name 2”, „Name 3”… (cel mult NAME_MAX caractere). */
function copyName(name: string, library: readonly CustomPlayerDefinition[]): string {
  const taken = new Set(library.map((entry) => entry.name.trim().toLowerCase()));
  for (let index = 2; index < 100; index += 1) {
    const suffix = ` ${index}`;
    const candidate = `${name.slice(0, NAME_MAX - suffix.length).trim()}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return name;
}

/** DUPLICATE: aceleași date, id nou, nume liber. */
const makeCopy = (definition: CustomPlayerDefinition, library: readonly CustomPlayerDefinition[]): CustomPlayerDefinition => ({
  ...structuredClone(definition),
  id: newCustomPlayerId(),
  name: copyName(definition.name, library),
  createdAt: Date.now(),
});

type Editing = { definition: CustomPlayerDefinition; photo: string | null; isNew: boolean };

function PlayerCreatorPage() {
  const router = useRouter();
  const fromSetup = useSearchParams().get("from") === "setup";
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const library = useMemo(() => (raw === null ? null : readCustomPlayerLibrary()), [raw]);
  const photos = useMemo(() => (raw === null ? {} : readCustomPlayerPhotos()), [raw]);
  const used = useMemo(() => (raw === null ? new Set<string>() : usedInCareer()), [raw]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<CustomPlayerDefinition | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);

  const cards = useMemo(
    () =>
      (library ?? []).map((definition) => {
        // Id-ul de previzualizare: gradele nu ating jucătorul cu același id dintr-o carieră în curs.
        const player = buildCareerCustomPlayer({ ...definition, id: "custom-preview" });
        return { definition, player, traits: player.traits.filter(isActiveTrait) };
      }),
    [library],
  );

  if (library === null) return null;
  const full = library.length >= MAX_CUSTOM_PLAYERS;
  const back = () => router.push(fromSetup ? "/new-game" : "/");

  const save = (definition: CustomPlayerDefinition, photo: string | null): boolean => {
    const index = library.findIndex((entry) => entry.id === definition.id);
    const next = index >= 0 ? library.map((entry) => (entry.id === definition.id ? definition : entry)) : [...library, definition];
    if (!writeCustomPlayerLibrary(next)) return false;
    // Poza separat: dacă nu încape, jucătorul rămâne salvat cu portretul cu inițiale.
    if ((photos[definition.id] ?? null) !== photo && !writeCustomPlayerPhoto(definition.id, photo)) {
      setStorageError("Storage is full: the photo could not be saved.");
    }
    notify();
    setEditing(null);
    return true;
  };

  const remove = (definition: CustomPlayerDefinition) => {
    if (!writeCustomPlayerLibrary(library.filter((entry) => entry.id !== definition.id))) {
      setStorageError("Storage is full: the library could not be updated.");
      return;
    }
    writeCustomPlayerPhoto(definition.id, null);
    notify();
  };

  const duplicate = (definition: CustomPlayerDefinition) => {
    if (full) return;
    setEditing({ definition: makeCopy(definition, library), photo: photos[definition.id] ?? null, isNew: true });
  };

  if (editing) {
    return (
      <SetupLayout onBack={() => setEditing(null)} title={editing.isNew ? "Create Player" : "Edit Player"} contentGap={12} bottomInset={16} fill>
        <PlayerCreatorForm
          key={editing.definition.id}
          initial={editing.definition}
          initialPhoto={editing.photo}
          library={library}
          isNew={editing.isNew}
          onCancel={() => setEditing(null)}
          onSave={save}
        />
      </SetupLayout>
    );
  }

  return (
    <>
      <SetupLayout onBack={back} title="Player Creator" contentGap={16} bottomInset={16} fill>
        <div className="flex min-h-0 flex-1 flex-col gap-[12px]" data-player-library>
          <div className="flex items-center gap-[16px]">
            <p className="body-small flex-1" style={{ color: "var(--text-secondary)" }}>
              Players you create join every new career as free agents. Changes apply to new careers only.{" "}
              <InfoTip term="custom-player" size={11} />
            </p>
            <span className="label" style={{ color: "var(--text-muted)", letterSpacing: "0.08em" }} data-library-count>
              {library.length}/{MAX_CUSTOM_PLAYERS}
            </span>
            <Button onClick={() => setEditing({ definition: blankPlayer(), photo: null, isNew: true })} disabled={full} className="w-[160px]">
              CREATE
            </Button>
          </div>
          {storageError && (
            <p className="body-small" style={{ color: "var(--danger)" }}>
              {storageError}
            </p>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {cards.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-[8px]" style={{ color: "var(--text-muted)" }}>
                <p className="body">No players yet.</p>
                <p className="body-small">Create one: name, photo, stats, champion masteries. Traits come from the stats.</p>
              </div>
            ) : (
              <div className="grid gap-[10px]" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))" }}>
                {cards.map(({ definition, player, traits }) => {
                  const locked = used.has(definition.id);
                  return (
                    <div
                      key={definition.id}
                      className="flex gap-[12px] rounded-[10px] p-[10px]"
                      style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-default)" }}
                      data-library-player={definition.id}
                    >
                      <div className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-[8px]">
                        <PlayerPortrait src={photos[definition.id]} name={player.name} initialsSize={24} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
                        <div className="flex items-center gap-[8px]">
                          <span className="label truncate" style={{ color: "var(--text-primary)", fontSize: 14 }}>{player.name}</span>
                          <span className="label" style={{ fontSize: 10, color: "var(--text-muted)" }}>{ROLE_LABELS[player.role]}</span>
                          <NationalityFlags codes={player.nationalities} />
                          <span className="label ml-auto" style={{ color: "var(--text-secondary)" }}>
                            {calculateOverall(player.stats)} OVR · {player.rosterPoints} RP
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-[4px]">
                          {traits.map((trait) => (
                            <TraitChip key={trait.id} trait={trait} size="small" />
                          ))}
                        </div>
                        <div className="mt-auto flex gap-[12px]">
                          {[
                            { label: "EDIT", onClick: () => setEditing({ definition, photo: photos[definition.id] ?? null, isNew: false }) },
                            { label: "DUPLICATE", onClick: () => duplicate(definition), disabled: full, title: full ? `The library is full (${MAX_CUSTOM_PLAYERS})` : undefined },
                            {
                              label: "DELETE",
                              onClick: () => setDeleting(definition),
                              disabled: locked,
                              title: locked ? "Used in your current career: it can't be deleted until you start a new game" : undefined,
                            },
                          ].map((action) => (
                            <button
                              key={action.label}
                              type="button"
                              onClick={action.onClick}
                              disabled={action.disabled}
                              title={action.title}
                              className="label disabled:cursor-not-allowed"
                              style={{ fontSize: 10, color: action.disabled ? "var(--text-muted)" : action.label === "DELETE" ? "var(--danger)" : "var(--primary)" }}
                            >
                              {action.label}
                            </button>
                          ))}
                          {locked && (
                            <span className="body-small" style={{ fontSize: 10, color: "var(--text-muted)" }}>
                              In your current career
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </SetupLayout>

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? ""}?`}
        description="The player is removed from the library. Careers already started keep their copy."
        primaryLabel="DELETE"
        secondaryLabel="CANCEL"
        onPrimaryAction={() => {
          if (deleting) remove(deleting);
          setDeleting(null);
        }}
        onSecondaryAction={() => setDeleting(null)}
      />
    </>
  );
}

export default function PlayerCreatorRoute() {
  return (
    <Suspense fallback={null}>
      <PlayerCreatorPage />
    </Suspense>
  );
}
