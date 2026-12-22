"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { parseSetupChoices, readSetupChoicesRaw, subscribeSetupChoices, type SetupChoices } from "@/app/utils/gameSettings";

/**
 * GAME_SETUP §1: alegerile din /new-game, pentru paginile de setup de după (regiune, echipă, roster). Fără ele (link
 * direct, tab nou), pagina redirecționează la /new-game. `redirect: false` doar citește (pagina /new-game însăși).
 */
export default function useSetupChoices({ redirect = true }: { redirect?: boolean } = {}): SetupChoices | null {
  const router = useRouter();
  // Pe server (și la hidratare) snapshot-ul e `undefined`: nu știm încă, deci fără redirect.
  const raw = useSyncExternalStore(subscribeSetupChoices, readSetupChoicesRaw, () => undefined);
  const choices = useMemo(() => (raw === undefined ? null : parseSetupChoices(raw)), [raw]);

  useEffect(() => {
    if (redirect && raw !== undefined && !choices) router.replace("/new-game");
  }, [redirect, raw, choices, router]);

  return choices;
}
