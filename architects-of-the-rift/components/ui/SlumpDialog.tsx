"use client";

// SPIRIT_VOLATILITY §5.1 — la începutul unui slump, primul dialog de după serie: peste celelalte (z-50), la z-60, pe
// orice pagină a dashboard-ului (userul ajunge acolo din BACK TO DASHBOARD). Slump-ul neanunțat stă în storage-ul de
// Spirit (pendingSlump), deci dialogul apare și după o reîncărcare, până la LATER.

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Dialog from "@/components/ui/Dialog";
import { players } from "@/app/data/players";
import { clearPendingSlump, readPendingSlump } from "@/app/draft-engine/playerSpiritStorage";

const SPIRIT_EVENT = "rift-spirit-updated";

export default function SlumpDialog() {
  const [pending, setPending] = useState<ReturnType<typeof readPendingSlump>>(null);

  useEffect(() => {
    const read = () => setPending(readPendingSlump());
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
  return createPortal(
    <div data-slump-dialog style={{ position: "relative", zIndex: 60 }}>
      <Dialog
        open
        onClose={later}
        title={`${name} is going through a rough patch`}
        description={`${name}'s Spirit dropped sharply. Players in a slump recover over a few series; a talk can help.`}
        primaryLabel="LATER"
        onPrimaryAction={later}
      />
    </div>,
    document.body,
  );
}
