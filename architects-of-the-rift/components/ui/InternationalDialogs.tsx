"use client";

// INTERNATIONALS §5.1–§5.3 — dialogurile turneelor: calificarea (după finala split-ului), eliminarea userului și
// rezultatele (campioana, finalista, Finals MVP, locul userului). Același cadru ca dialogul de playoff.

import { createPortal } from "react-dom";
import { useEffect } from "react";
import Button from "@/components/ui/Button";
import TeamLogo from "@/components/ui/TeamLogo";
import CoachMarks from "@/components/ui/CoachMarks";
import PlayerPortrait from "@/components/ui/PlayerPortrait";
import { RegionTag } from "@/components/ui/SeriesSchedule";
import { teams } from "@/app/data/teams";
import { players } from "@/app/data/players";
import { getChampionById } from "@/app/draft-engine/draftEvaluator";
import type { InternationalFinalsMvp } from "@/app/utils/internationalStorage";

const teamsBySlug = new Map(teams.map((team) => [team.slug, team]));

function Shell({ title, children, dataDialog }: { title: string; children: React.ReactNode; dataDialog: string }) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(11,11,15,0.40)] px-[16px] backdrop-blur-[4px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-international-dialog={dataDialog}
        className="flex w-full max-w-[700px] flex-col items-center gap-[24px] rounded-[16px] bg-[var(--bg-surface)] px-[40px] py-[40px] text-center shadow-[0_24px_80px_rgba(0,0,0,0.45)]"
      >
        <h2 className="h1 text-[var(--text-primary)]">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function TeamLine({ slug, region }: { slug: string; region?: string }) {
  const team = teamsBySlug.get(slug);
  if (!team) return null;
  return (
    <span className="inline-flex items-center gap-[8px]">
      <TeamLogo team={team} size={28} />
      <span className="body-large text-[var(--text-primary)]" style={{ fontWeight: 700 }}>
        {team.name}
      </span>
      {region && <RegionTag region={region.toUpperCase()} />}
    </span>
  );
}

const continueButtonClass = "min-w-[186px] !rounded-[16px]";

/** §5.1 pct. 2: „You qualified for MSI as LCK's 2nd seed.” / „You did not qualify for MSI.”, plus lista ligii. */
export function QualificationDialog({
  tournamentName,
  message,
  qualifiedFromLeague,
  leagueLabel,
  onContinue,
}: {
  tournamentName: string;
  message: string;
  qualifiedFromLeague: { slug: string; description: string }[];
  leagueLabel: string;
  onContinue: () => void;
}) {
  return (
    <Shell title={`${tournamentName} Qualification`} dataDialog="qualification">
      <p data-coach="qualification" className="body-large text-[var(--text-primary)]">{message}</p>
      {qualifiedFromLeague.length > 0 && (
        <div className="flex flex-col items-center gap-[8px]">
          <p className="label text-[var(--text-secondary)]">Qualified from {leagueLabel}</p>
          {qualifiedFromLeague.map((entry) => (
            <span key={entry.slug} className="flex items-center gap-[12px]">
              <TeamLine slug={entry.slug} />
              <span className="body-small text-[var(--text-secondary)]">{entry.description}</span>
            </span>
          ))}
        </div>
      )}
      <Button variant="main" onClick={onContinue} className={continueButtonClass}>
        CONTINUE
      </Button>
      {/* ONBOARDING §3: prima calificare la un turneu internațional. */}
      <CoachMarks tip="international-qualification" />
    </Shell>
  );
}

/** §5.2: „Eliminated from MSI 2027”, cu locul obținut. */
export function EliminatedDialog({ tournamentLabel, placeLabel, onContinue }: { tournamentLabel: string; placeLabel: string; onContinue: () => void }) {
  return (
    <Shell title={`Eliminated from ${tournamentLabel}`} dataDialog="eliminated">
      <p className="body-large text-[var(--text-primary)]">Your result: {placeLabel}</p>
      <p className="body-small text-[var(--text-secondary)]">The rest of the tournament will be simulated.</p>
      <Button variant="main" onClick={onContinue} className={continueButtonClass}>
        CONTINUE
      </Button>
    </Shell>
  );
}

/** §5.3: campioana, finalista, Finals MVP (poza, echipa, campionul cel mai jucat în finală) și locul userului. */
export function InternationalResultsDialog({
  tournamentLabel,
  championSlug,
  runnerUpSlug,
  regionOf,
  finalsMvp,
  userResult,
  loading,
  onContinue,
}: {
  tournamentLabel: string;
  championSlug: string;
  runnerUpSlug: string;
  regionOf: (slug: string) => string;
  finalsMvp: InternationalFinalsMvp | null;
  userResult: string | null;
  loading: boolean;
  onContinue: () => void;
}) {
  const mvpPlayer = finalsMvp ? players.find((player) => player.id === finalsMvp.playerId) : null;
  const mvpChampion = finalsMvp?.championId ? getChampionById(finalsMvp.championId) : null;
  const mvpTeam = finalsMvp ? teamsBySlug.get(finalsMvp.teamSlug) : null;
  return (
    <Shell title={`${tournamentLabel} Results`} dataDialog="results">
      <div className="flex w-full flex-col items-center gap-[16px]">
        <div className="flex flex-col items-center gap-[6px]">
          <p className="label text-[var(--text-highlight)]">Champion</p>
          <TeamLine slug={championSlug} region={regionOf(championSlug)} />
        </div>
        <div className="flex flex-col items-center gap-[6px]">
          <p className="label text-[var(--text-secondary)]">Runner-up</p>
          <TeamLine slug={runnerUpSlug} region={regionOf(runnerUpSlug)} />
        </div>
        {finalsMvp && (
          <div className="flex flex-col items-center gap-[8px]">
            <p className="label text-[var(--text-secondary)]">Finals MVP</p>
            <div className="flex items-center gap-[16px] rounded-[12px] border border-[var(--border-default)] px-[16px] py-[12px]">
              <div className="overflow-hidden rounded-[8px]" style={{ width: 64, height: 64 }}>
                <PlayerPortrait src={mvpPlayer?.image} name={finalsMvp.playerName} style={{ width: 64, height: 64, objectFit: "cover" }} />
              </div>
              <div className="flex flex-col items-start gap-[2px] text-left">
                <span className="body-large text-[var(--text-primary)]" style={{ fontWeight: 700 }}>
                  {finalsMvp.playerName}
                </span>
                <span className="body-small text-[var(--text-secondary)]">
                  {mvpTeam?.name ?? finalsMvp.teamSlug}
                  {mvpChampion ? ` · ${mvpChampion.name}` : ""} · AVG. Grade {finalsMvp.grade.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        )}
        {userResult && <p className="body-large text-[var(--text-primary)]">Your result: {userResult}</p>}
      </div>
      <Button variant="main" onClick={onContinue} loading={loading} className={continueButtonClass}>
        CONTINUE
      </Button>
    </Shell>
  );
}
