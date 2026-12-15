"use client";

// DRAFT_LOCK §2.2 — ieșirea dintr-o serie în curs: back-ul browserului și butonul din pagină deschid „Leave the
// series?”. Back-ul se prinde cu o intrare în plus în istoric (aceeași adresă, marcată): la back se ajunge pe intrarea
// de dedesubt, tot pe pagina seriei, și se deschide dialogul; STAY pune intrarea la loc. Totul e deja salvat la fiecare
// acțiune, deci LEAVE doar duce la pagina de start.

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Dialog from "@/components/ui/Dialog";

const MARK = "riftSeriesGuard";

const isMarked = () => Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);
function pushMark() {
  window.history.pushState({ ...((window.history.state as Record<string, unknown> | null) ?? {}), [MARK]: true }, "", window.location.href);
}

export default function LeaveSeriesDialog({
  active,
  open,
  onOpen,
  onClose,
}: {
  /** Seria e încă blocată (până la rezultatul ei). */
  active: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!active) return;
    if (!isMarked()) pushMark();
    const onPopState = () => {
      if (!isMarked()) onOpen();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [active, onOpen]);

  const stay = () => {
    if (!isMarked()) pushMark();
    onClose();
  };

  if (!open || !active) return null;
  // Peste ecranul de rezultate (tot z-50, portal în body): stratul lui, la z-60.
  return createPortal(
    <div style={{ position: "relative", zIndex: 60 }}>
      <Dialog
        open
        onClose={stay}
        title="Leave the series?"
        description="Your series is saved exactly where you are. You can't open the dashboard until it ends. Press Continue on the start page to come back here."
        secondaryLabel="STAY"
        onSecondaryAction={stay}
        primaryLabel="LEAVE TO START PAGE"
        onPrimaryAction={() => {
          onClose();
          router.push("/");
        }}
      />
    </div>,
    document.body,
  );
}
