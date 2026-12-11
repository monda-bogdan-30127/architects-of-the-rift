"use client";

// INTERNATIONALS §3.2: worker-ul celorlalte ligi trăiește cât userul e în zona de joc (dashboard, roster, draft).
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { pauseOtherLeagues, startOtherLeagues, stopOtherLeagues } from "@/app/utils/otherLeaguesController";

export default function OtherLeaguesRunner() {
  const pathname = usePathname();
  // Decizia B (CPU): cu worker-ul pornit, pick-urile AI-ului din draftul userului costau ~38% mai mult (21 → 29 ms
  // peste timer-ul de 450 ms, măsurat în Chrome), peste pragul de 20%: pe ecranul de draft worker-ul stă în pauză
  // (după seria în curs).
  const inDraft = pathname?.includes("/draft") ?? false;

  useEffect(() => {
    startOtherLeagues();
    return () => stopOtherLeagues();
  }, []);

  useEffect(() => {
    pauseOtherLeagues(inDraft);
  }, [inDraft]);

  return null;
}
