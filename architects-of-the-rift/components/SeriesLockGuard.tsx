"use client";

// DRAFT_LOCK §2.2 — cât o serie e în curs, orice pagină a jocului (în afară de pagina de start și de pagina seriei)
// duce înapoi la serie. Pagina blocată nu se randează deloc (nici efectele ei: worker-ul celorlalte ligi, dialogurile
// care scriu în localStorage). Pe server și la hidratare starea nu e cunoscută: atunci nu se randează nimic, apoi
// pagina sau redirecționarea.

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useIsClient } from "@/app/hooks/useClientStorage";
import { useLockedSeries } from "@/app/utils/seriesLock";

export default function SeriesLockGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const isClient = useIsClient();
  const lock = useLockedSeries();
  const free = pathname === "/";
  const blocked = !free && lock !== null && pathname !== lock.href;
  const target = blocked ? lock.href : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [router, target]);

  if (free) return children;
  if (!isClient || blocked) return null;
  return children;
}
