"use client";

// PLAYTEST_2 C2 — dialogul de premii de la finalul sezonului regulat, la nivelul dialogului de rezultate de la
// internaționale: Season MVP cu poza, echipa și cifrele; All-Pro 1st / 2nd / 3rd pe rol, în tabel; Most Player of
// the Match cu numărul de Game MVP-uri. Jucătorii userului sunt evidențiați.

import { useEffect } from "react";
import Button from "@/components/ui/Button";
import TeamLogo from "@/components/ui/TeamLogo";
import PlayerPortrait from "@/components/ui/PlayerPortrait";
import CoachMarks from "@/components/ui/CoachMarks";
import { teams } from "@/app/data/teams";
import { players } from "@/app/data/players";
import type { Role } from "@/app/types/champion";
import type { RegularSeasonAwards, SeasonAwardee } from "@/app/draft-engine/awardsStorage";

const teamsBySlug = new Map(teams.map((team) => [team.slug, team]));
const ROLE_ROWS: { role: Role; label: string }[] = [
  { role: "top", label: "TOP" },
  { role: "jungle", label: "JUNGLE" },
  { role: "mid", label: "MID" },
  { role: "adc", label: "ADC" },
  { role: "support", label: "SUPPORT" },
];
const TEAM_COLUMNS = ["1st Team", "2nd Team", "3rd Team"];
const HIGHLIGHT = "var(--text-highlight)";

function AwardeeName({ person, userTeam, size = 20 }: { person: SeasonAwardee; userTeam: string; size?: number }) {
  const team = teamsBySlug.get(person.team);
  const isUser = person.team === userTeam;
  return (
    <span className="inline-flex min-w-0 items-center gap-[8px]" data-user-player={isUser || undefined}>
      {team ? <TeamLogo team={team} size={size} /> : null}
      <span
        className="truncate"
        style={{ fontWeight: 700, color: isUser ? HIGHLIGHT : "var(--text-primary)" }}
        title={`${person.name}${team ? ` · ${team.name}` : ""}`}
      >
        {person.name}
      </span>
    </span>
  );
}

export default function RegularSeasonAwardsDialog({
  open,
  awards,
  userTeam,
  onClose,
}: {
  open: boolean;
  awards: RegularSeasonAwards | null;
  userTeam: string;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleEscape);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;

  const mvp = awards?.mvp ?? null;
  const mvpPlayer = mvp ? players.find((player) => player.id === mvp.playerId) : null;
  const mvpTeam = mvp ? teamsBySlug.get(mvp.team) : null;
  const potm = awards?.mostPotm ?? null;
  const mvpIsUser = mvp?.team === userTeam;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(11,11,15,0.56)] px-[16px] backdrop-blur-[4px]" aria-hidden={!open}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="awards-dialog-title"
        className="relative flex max-h-[calc(100vh-32px)] w-full max-w-[860px] flex-col overflow-y-auto rounded-[16px] border border-[rgba(255,255,255,0.04)] bg-[var(--bg-surface)] px-[40px] py-[32px] shadow-[0_24px_80px_rgba(0,0,0,0.45)]"
      >
        <div className="flex flex-col items-center gap-[24px] text-center">
          <div className="flex flex-col items-center gap-[4px]">
            <h2 id="awards-dialog-title" className="h1 text-[var(--text-primary)]">
              Awards
            </h2>
            <p className="body-small text-[var(--text-secondary)]">The Regular Season is over.</p>
          </div>

          <div data-coach="awards" className="flex w-full flex-col items-center gap-[24px]">
            {/* Season MVP */}
            <div className="flex flex-col items-center gap-[8px]" data-award="season-mvp">
              <p className="label text-[var(--text-highlight)]">Season MVP</p>
              {mvp ? (
                <div
                  className="flex items-center gap-[16px] rounded-[12px] border px-[16px] py-[12px]"
                  style={{ borderColor: mvpIsUser ? HIGHLIGHT : "var(--border-default)" }}
                >
                  <div className="overflow-hidden rounded-[8px]" style={{ width: 72, height: 72 }}>
                    <PlayerPortrait src={mvpPlayer?.image} name={mvp.name} style={{ width: 72, height: 72, objectFit: "cover" }} />
                  </div>
                  <div className="flex flex-col items-start gap-[4px] text-left">
                    <span className="body-large" style={{ fontWeight: 700, color: mvpIsUser ? HIGHLIGHT : "var(--text-primary)" }}>
                      {mvp.name}
                    </span>
                    <span className="inline-flex items-center gap-[6px] body-small text-[var(--text-secondary)]">
                      {mvpTeam ? <TeamLogo team={mvpTeam} size={18} /> : null}
                      {mvpTeam?.name ?? mvp.team} · {mvp.role.toUpperCase()}
                    </span>
                    <span className="body-small text-[var(--text-primary)]">
                      AVG. Score {mvp.avgScore.toFixed(2)} · {mvp.gameMvps} Game MVP{mvp.gameMvps === 1 ? "" : "s"} · {Math.round(mvp.winRate)}% WR
                    </span>
                  </div>
                </div>
              ) : (
                <p className="body-large text-[var(--text-secondary)]">—</p>
              )}
            </div>

            {/* All-Pro */}
            <div className="flex w-full flex-col items-center gap-[8px]" data-award="all-pro">
              <p className="label text-[var(--text-secondary)]">All-Pro Teams</p>
              <table className="w-full table-fixed border-collapse text-left" style={{ fontSize: 13 }}>
                <thead>
                  <tr>
                    <th className="w-[84px] pb-[6px] label text-[var(--text-secondary)]" />
                    {TEAM_COLUMNS.map((label) => (
                      <th key={label} className="pb-[6px] label text-[var(--text-secondary)]">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ROLE_ROWS.map(({ role, label }) => (
                    <tr key={role} className="border-t border-[var(--border-default)]">
                      <td className="py-[8px] label text-[var(--text-secondary)]">{label}</td>
                      {[0, 1, 2].map((rank) => {
                        const person = awards?.allPro[role]?.[rank] ?? null;
                        const isUser = person?.team === userTeam;
                        return (
                          <td
                            key={rank}
                            className="py-[8px] pr-[8px]"
                            style={isUser ? { background: "rgba(200,170,110,0.08)" } : undefined}
                          >
                            {person ? <AwardeeName person={person} userTeam={userTeam} /> : <span className="text-[var(--text-secondary)]">—</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Most Player of the Match */}
            <div className="flex flex-col items-center gap-[8px]" data-award="most-potm">
              <p className="label text-[var(--text-secondary)]">Most Player of the Match</p>
              {potm ? (
                <span className="inline-flex items-center gap-[8px] body-large">
                  <AwardeeName person={potm} userTeam={userTeam} size={24} />
                  <span className="text-[var(--text-secondary)]">
                    · {potm.gameMvps} Game MVP{potm.gameMvps === 1 ? "" : "s"}
                  </span>
                </span>
              ) : (
                <p className="body-large text-[var(--text-secondary)]">—</p>
              )}
            </div>
          </div>

          <Button variant="main" onClick={onClose} data-coach="to-playoffs">
            MOVE TO PLAYOFFS
          </Button>
        </div>
      </div>
      {/* ONBOARDING §3: primul sfârșit de sezon regulat. */}
      <CoachMarks tip="regular-season-end" />
    </div>
  );
}
