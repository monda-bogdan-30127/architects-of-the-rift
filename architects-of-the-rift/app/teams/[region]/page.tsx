"use client";

import CoachMarks from "@/components/ui/CoachMarks";
import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import SetupLayout from "@/components/ui/SetupLayout";
import TeamCard from "@/components/ui/TeamCard";
import Dialog from "@/components/ui/Dialog";
import { teams } from "@/app/data/teams";
import type { Team } from "@/app/types/team";
import useSetupChoices from "@/app/hooks/useSetupChoices";

export default function TeamsPage() {
  const router = useRouter();
  const params = useParams<{ region: string }>();
  useSetupChoices(); // GAME_SETUP §1: fără setări → /new-game

  const region = (params.region ?? "").toLowerCase();

  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const regionTeams = useMemo(() => {
    return teams
      .filter((team) => team.region.toLowerCase() === region)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [region]);

  const handleOpenDialog = (team: Team) => {
    setSelectedTeam(team);
    setIsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
    setSelectedTeam(null);
  };

  const handleDraftNewRoster = () => {
    if (!selectedTeam) return;

    router.push(`/teams/${region}/${selectedTeam.slug}/draft`);
  };

  return (
    <>
      <SetupLayout
        onBack={() => router.push("/select-region")}
        subtitle={<span data-coach="region">{region.toUpperCase()} Region</span>}
        title="Choose Your Team"
      >
        <div className="grid grid-cols-5 gap-[24px]" data-coach="team-grid">
          {regionTeams.map((team) => (
            <TeamCard
              key={team.id}
              team={team}
              onClick={() => handleOpenDialog(team)}
            />
          ))}
        </div>
      </SetupLayout>

      {/* ONBOARDING §3, sfatul 1 */}
      <CoachMarks tip="choose-team" active={!isDialogOpen} />

      <Dialog
        open={isDialogOpen}
        onClose={handleCloseDialog}
        title={selectedTeam?.name ?? ""}
        description="You’ll draft a new roster for this team. You won’t be able to return to this selection later."
        primaryLabel="DRAFT NEW ROSTER"
        onPrimaryAction={handleDraftNewRoster}
      />
    </>
  );
}