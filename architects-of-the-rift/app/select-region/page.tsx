"use client";

import { useRouter } from "next/navigation";
import RegionCard from "@/components/ui/RegionCard";
import SetupLayout from "@/components/ui/SetupLayout";
import { regions } from "../data/regions";
import useSetupChoices from "@/app/hooks/useSetupChoices";

export default function SelectRegionPage() {
  const router = useRouter();
  const setupChoices = useSetupChoices(); // GAME_SETUP §1: fără setări → /new-game
  // GAME_SETUP §6.1: echipa creată → formularul ei, nu lista de echipe.
  const regionHref = (id: string) => (setupChoices?.team === "custom" ? `/teams/${id}/create` : `/teams/${id}`);

  const isSingleRegion = regions.length === 1;

  return (
    <SetupLayout onBack={() => router.push(setupChoices?.leagueRosters === "custom" ? "/new-game/league-editor" : "/new-game")} title="Choose Your Region">
      {isSingleRegion ? (
        <div className="flex justify-center">
          <RegionCard
            region={regions[0]}
            onClick={() => router.push(regionHref(regions[0].id))}
          />
        </div>
      ) : (
        // UI_FIXES_2 A4: grila ocupă toată lățimea containerului, ca grila de echipe.
        <div className="flex justify-between gap-[16px]">
          {regions.map((region) => (
            <RegionCard
              key={region.id}
              region={region}
              onClick={() => router.push(regionHref(region.id))}
            />
          ))}
        </div>
      )}
    </SetupLayout>
  );
}
