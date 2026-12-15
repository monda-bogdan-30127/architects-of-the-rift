"use client";

// SPIRIT_VOLATILITY §5.1 — la începutul unui slump, primul dialog de după serie: peste celelalte (z-50), la z-60, pe
// orice pagină a dashboard-ului (userul ajunge acolo din BACK TO DASHBOARD). Slump-ul neanunțat stă în storage-ul de
// Spirit (pendingSlump), deci dialogul apare și după o reîncărcare, până la TALK / LATER. TALK doar dacă discuția din
// split n-a fost folosită (§7).

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Dialog from "@/components/ui/Dialog";
import CoachMarks from "@/components/ui/CoachMarks";
import { players } from "@/app/data/players";
import { clearPendingSlump, readPendingSlump } from "@/app/draft-engine/playerSpiritStorage";
import { canTalk, talkToPlayer } from "@/app/draft-engine/playerSpiritTalk";

const SPIRIT_EVENT = "rift-spirit-updated";

export default function SlumpDialog() {
  const [pending, setPending] = useState<{ playerId: string; seriesId: string; talk: boolean } | null>(null);

  useEffect(() => {
    const read = () => {
      const next = readPendingSlump();
      setPending(next ? { ...next, talk: canTalk(next.playerId) } : null);
    };
    read();
    window.addEventListener(SPIRIT_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(SPIRIT_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);

  const later = useCallback(() => {
    clearPendingSlump();
    setPending(null);
  }, []);

  if (!pending) return null;
  const name = players.find((player) => player.id === pending.playerId)?.name ?? "A player";
  const talk = () => {
    clearPendingSlump();
    talkToPlayer(pending.playerId);
    setPending(null);
  };
  return createPortal(
    <div data-slump-dialog style={{ position: "relative", zIndex: 60 }}>
      <Dialog
        open
        onClose={later}
        title={`${name} is going through a rough patch`}
        description={`${name}'s Spirit dropped sharply. Players in a slump recover over a few series; a talk can help.`}
        primaryLabel={pending.talk ? "TALK" : "LATER"}
        onPrimaryAction={pending.talk ? talk : later}
        secondaryLabel={pending.talk ? "LATER" : undefined}
        onSecondaryAction={pending.talk ? later : undefined}
        coach={pending.talk ? "slump-talk" : undefined}
      />
      <CoachMarks tip="first-slump" />
    </div>,
    document.body,
  );
}
