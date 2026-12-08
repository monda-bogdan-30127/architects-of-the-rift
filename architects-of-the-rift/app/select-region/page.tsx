"use client";

import { useRouter } from "next/navigation";
import RegionCard from "@/components/ui/RegionCard";
import SetupLayout from "@/components/ui/SetupLayout";
import { regions } from "../data/regions";

export default function SelectRegionPage() {
  const router = useRouter();

  const isSingleRegion = regions.length === 1;

  return (
    <SetupLayout onBack={() => router.push("/")} title="Choose Your Region">
      {isSingleRegion ? (
        <div className="flex justify-center">
          <RegionCard
            region={regions[0]}
            onClick={() => router.push(`/teams/${regions[0].id}`)}
          />
        </div>
      ) : (
        // UI_FIXES_2 A4: grila ocupă toată lățimea containerului, ca grila de echipe.
        <div className="flex justify-between gap-[16px]">
          {regions.map((region) => (
            <RegionCard
              key={region.id}
              region={region}
              onClick={() => router.push(`/teams/${region.id}`)}
            />
          ))}
        </div>
      )}
    </SetupLayout>
  );
}
