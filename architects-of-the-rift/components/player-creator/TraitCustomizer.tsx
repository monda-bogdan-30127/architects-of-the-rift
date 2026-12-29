"use client";

// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.4 — trait-urile jucătorului creat: lista automată (live), CUSTOMIZE deschide
// alegerea manuală (cel mult 3, rolurile, excluderile, unul pe familie), RESET TO AUTO revine la lista automată.

import { useState } from "react";
import TraitChip from "@/components/ui/TraitChip";
import type { Role } from "@/app/types/champion";
import { isActiveTrait, PLAYER_TRAIT_INFO, MAX_PLAYER_TRAITS, type PlayerTrait, type PlayerTraitId } from "@/app/types/playerTraits";
import { customizableTraits, manualTraitList, traitBlockReason } from "@/app/utils/customPlayerTraits";

type Props = {
  role: Role;
  /** Lista automată, calculată live. */
  autoTraits: readonly PlayerTrait[];
  /** Lista manuală; `undefined` = automat. */
  manual: readonly PlayerTraitId[] | undefined;
  onChange: (manual: PlayerTraitId[] | undefined) => void;
};

const smallButton = {
  fontSize: 10,
  background: "var(--bg-surface)",
  color: "var(--text-secondary)",
  border: "1px solid var(--border-default)",
} as const;

export default function TraitCustomizer({ role, autoTraits, manual, onChange }: Props) {
  const [open, setOpen] = useState(false);
  // Doar trait-urile cu efect (familiile active) se văd și se pot alege.
  const activeAuto = autoTraits.filter(isActiveTrait);
  const shown = manual ? manualTraitList(manual) : activeAuto;
  const chosen = manual ?? activeAuto.map((trait) => trait.id);

  const toggle = (id: PlayerTraitId) => {
    if (chosen.includes(id)) onChange(chosen.filter((other) => other !== id));
    else if (!traitBlockReason(role, chosen, id)) onChange([...chosen, id]);
  };

  return (
    <div className="flex flex-col gap-[4px]">
      <div className="flex items-center gap-[6px]">
        <span className="label" style={{ color: "var(--text-muted)", fontSize: 10 }}>
          TRAITS ({manual ? "CUSTOM" : "AUTOMATIC"})
        </span>
        <span className="flex-1" />
        <button type="button" className="label rounded-[5px] px-[6px] py-[2px]" style={smallButton} onClick={() => setOpen((value) => !value)} aria-expanded={open} data-trait-customize>
          {open ? "DONE" : "CUSTOMIZE"}
        </button>
        {manual && (
          <button type="button" className="label rounded-[5px] px-[6px] py-[2px]" style={smallButton} onClick={() => onChange(undefined)} data-trait-reset>
            RESET TO AUTO
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-[4px]" data-live-traits>
        {shown.length ? shown.map((trait) => <TraitChip key={trait.id} trait={trait} size="small" />) : (
          <span className="body-small" style={{ color: "var(--text-muted)" }}>None</span>
        )}
      </div>
      {open && (
        <div className="flex flex-col gap-[4px] rounded-[8px] p-[6px]" style={{ background: "var(--bg-surface)" }} data-trait-picker>
          <span className="body-small" style={{ color: "var(--text-muted)", fontSize: 10 }}>
            Up to {MAX_PLAYER_TRAITS}, one per family (Macro: a shotcalling trait plus a jungle side). Picking replaces the automatic list.
          </span>
          <div className="flex flex-wrap gap-[4px]">
            {customizableTraits(role).map((id) => {
              const active = chosen.includes(id);
              const blocked = active ? null : traitBlockReason(role, chosen, id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => toggle(id)}
                  disabled={Boolean(blocked)}
                  title={blocked ?? undefined}
                  aria-pressed={active}
                  className="label rounded-[999px] px-[8px] py-[2px]"
                  style={{
                    fontSize: 10,
                    background: active ? "var(--primary)" : "transparent",
                    color: active ? "#000" : blocked ? "var(--text-muted)" : "var(--text-secondary)",
                    border: `1px solid ${active ? "var(--primary)" : "rgba(255,255,255,0.14)"}`,
                    opacity: blocked ? 0.45 : 1,
                    cursor: blocked ? "not-allowed" : "pointer",
                  }}
                >
                  {PLAYER_TRAIT_INFO[id].label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
