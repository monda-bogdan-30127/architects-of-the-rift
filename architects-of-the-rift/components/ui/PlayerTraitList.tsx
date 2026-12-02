// PLAYTEST_1_FIXES §8 — trait-urile care definesc jucătorul, în locul etichetelor vechi de stil („Controller · Weakside”):
// trait-urile active (familiile cu efecte implementate), maxim 3, ordonate după intensitate, ca chip-uri cu tooltip.
// Fără trait-uri: „No defining traits”. Aceeași componentă peste tot (card, tooltip, roster, alegerea echipei).

import type { Player } from "@/app/types/player";
import { isActiveTrait, type PlayerTrait } from "@/app/types/playerTraits";
import TraitChip from "@/components/ui/TraitChip";

export const MAX_DEFINING_TRAITS = 3;

/** Trait-urile active ale jucătorului, cele mai puternice primele (intensity 2 înaintea lui 1), maxim 3. */
export function getDefiningTraits(player: Pick<Player, "traits"> | null | undefined): PlayerTrait[] {
  return (player?.traits ?? [])
    .filter(isActiveTrait)
    .map((trait, index) => ({ trait, index }))
    .sort((a, b) => (b.trait.intensity ?? 1) - (a.trait.intensity ?? 1) || a.index - b.index)
    .slice(0, MAX_DEFINING_TRAITS)
    .map((entry) => entry.trait);
}

type Props = {
  player: Pick<Player, "traits"> | null | undefined;
  size?: "small" | "normal";
  align?: "start" | "center";
};

export default function PlayerTraitList({ player, size = "normal", align = "start" }: Props) {
  const traits = getDefiningTraits(player);
  if (!traits.length) {
    return (
      <span style={{ fontSize: size === "small" ? 10 : 11, color: "var(--text-muted)", letterSpacing: "0.04em", textTransform: "uppercase" }}>
        No defining traits
      </span>
    );
  }
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: size === "small" ? 4 : 6, justifyContent: align === "center" ? "center" : "flex-start" }}>
      {traits.map((trait) => (
        <TraitChip key={trait.id} trait={trait} size={size} />
      ))}
    </div>
  );
}
