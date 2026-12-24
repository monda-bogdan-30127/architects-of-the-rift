"use client";

import CoachMarks from "@/components/ui/CoachMarks";
import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import SetupLayout from "@/components/ui/SetupLayout";
import TeamCard from "@/components/ui/TeamCard";
import Dialog from "@/components/ui/Dialog";
import { getTeams } from "@/app/data/teamRegistry";
import type { Team } from "@/app/types/team";
import useSetupChoices from "@/app/hooks/useSetupChoices";
import { getPlayerById, getPlayers } from "@/app/data/playerRegistry";
import type { Role } from "@/app/types/champion";
import { calculateOverall } from "@/app/utils/playerUtils";
import { buildDraftSave } from "@/app/draft-engine/buildDraftSave";
import { settingsFromChoices } from "@/app/utils/gameSettings";
import { safeSetItem } from "@/app/utils/safeStorage";

const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];
const ROLE_LABELS: Record<Role, string> = { top: "TOP", jungle: "JGL", mid: "MID", adc: "ADC", support: "SUP" };

/** GAME_SETUP §4: titularii reali ai echipei, pe rol. */
function currentRosterOf(team: Team): Record<Role, string> {
  const roster = { top: "", jungle: "", mid: "", adc: "", support: "" } as Record<Role, string>;
  for (const player of getPlayers()) if (player.teamId === team.id) roster[player.role] = player.id;
  return roster;
}

/** GAME_SETUP §4: cei 5 jucători din dialogul „Current roster”. */
function CurrentRosterList({ team }: { team: Team }) {
  const roster = currentRosterOf(team);
  return (
    <div className="flex w-full flex-col gap-[6px]" data-current-roster>
      {ROLE_ORDER.map((role) => {
        const player = getPlayerById(roster[role]);
        return (
          <div key={role} className="flex items-center gap-[12px] rounded-[8px] px-[12px] py-[6px] text-left" style={{ background: "var(--bg-elevated)" }}>
            <span className="label w-[36px]" style={{ color: "var(--text-muted)" }}>{ROLE_LABELS[role]}</span>
            <span className="body flex-1" style={{ color: "var(--text-primary)" }}>{player?.name ?? "—"}</span>
            {player && (
              <span className="body-small" style={{ color: "var(--text-secondary)" }}>
                {calculateOverall(player.stats)} OVR
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function TeamsPage() {
  const router = useRouter();
  const params = useParams<{ region: string }>();
  const setupChoices = useSetupChoices(); // GAME_SETUP §1: fără setări → /new-game
  const currentRoster = setupChoices?.team === "existing" && setupChoices.rosterMode === "current";

  const region = (params.region ?? "").toLowerCase();

  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const regionTeams = useMemo(() => {
    return getTeams()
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

  // GAME_SETUP §4: rosterul real, salvat direct (fără transferuri), și peste buget.
  const handleStartWithCurrentRoster = () => {
    if (!selectedTeam || !setupChoices) return;
    const save = buildDraftSave({ region, teamSlug: selectedTeam.slug, selection: currentRosterOf(selectedTeam), settings: settingsFromChoices(setupChoices) });
    // STORAGE_SAFETY §1: fără salvare (memoria plină), jocul nu pornește; banner-ul spune de ce.
    if (!safeSetItem("rift-draft-save", JSON.stringify(save))) return;
    router.push("/gameplay-dashboard");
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
        description={
          currentRoster
            ? "You’ll start with this team’s current roster. You won’t be able to return to this selection later."
            : "You’ll draft a new roster for this team. You won’t be able to return to this selection later."
        }
        primaryLabel={currentRoster ? "START WITH THIS ROSTER" : "DRAFT NEW ROSTER"}
        onPrimaryAction={currentRoster ? handleStartWithCurrentRoster : handleDraftNewRoster}
      >
        {currentRoster && selectedTeam ? <CurrentRosterList team={selectedTeam} /> : null}
      </Dialog>
    </>
  );
}