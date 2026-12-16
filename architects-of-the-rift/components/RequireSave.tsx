"use client";

// PLAYTEST_2 A2: fără salvare, zona de joc (/gameplay-dashboard/**) nu are ce arăta: redirecționare la pagina de start.
// Până la montarea pe client nu se știe dacă există salvare, deci nu se randează nimic (fără clipirea unui dashboard gol).

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useIsClient, useStoredString } from "@/app/hooks/useClientStorage";

const SAVE_KEY = "rift-draft-save";

export default function RequireSave({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const isClient = useIsClient();
  const hasSave = Boolean(useStoredString(SAVE_KEY));
  const missing = isClient && !hasSave;

  useEffect(() => {
    if (missing) router.replace("/");
  }, [missing, router]);

  if (!isClient || missing) return null;
  return <>{children}</>;
}
