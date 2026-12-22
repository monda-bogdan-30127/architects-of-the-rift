"use client";

// PLAYTEST_1_FIXES §10.2 — Roster → AWARDS, pe orice jucător: premiile reale (players.ts, §10.3) și cele din joc
// (rift-awards), în două secțiuni (International / Regional), descrescător după an.

import { useMemo } from "react";
import { getTeams } from "@/app/data/teamRegistry";
import type { Player, PlayerAward, PlayerAwardKind } from "@/app/types/player";
import { AWARD_LABELS, type AwardRecord } from "@/app/draft-engine/awardsStorage";
import { competitionLabel } from "@/app/draft-engine/gameLogStorage";

type DisplayAward = PlayerAward & { inGame: boolean };

// Split-urile din joc și cele reale (LTA 2025: split-1 … split-3), în ordine cronologică în an.
const SPLIT_RANK: Record<string, number> = { winter: 0, "split-1": 0, spring: 1, "split-2": 1, summer: 2, "split-3": 2 };
const AWARD_RANK: Record<PlayerAwardKind, number> = {
  champion: 0,
  finals_mvp: 1,
  season_mvp: 2,
  rookie_of_the_year: 3,
  all_pro_1: 4,
  all_pro_2: 5,
  all_pro_3: 6,
  most_potm: 7,
};
const MVP_AWARDS: PlayerAwardKind[] = ["season_mvp", "finals_mvp"];

const teamLabel = (team: string) => getTeams().find((entry) => entry.slug === team || entry.id === team)?.name ?? team;
const capitalize = (value: string) => `${value[0]?.toUpperCase() ?? ""}${value.slice(1)}`;

/** „2027 Spring · LCS · All-Pro 1st Team (Cloud9)”. */
function formatAward(award: PlayerAward) {
  // INTERNATIONALS §5.4: turneele, „MSI 2027 · Champion (Gen.G)”.
  if (award.league.type === "international" && !award.split) {
    return `${competitionLabel(award.league)} ${award.year} · ${AWARD_LABELS[award.award] ?? award.award} (${teamLabel(award.team)})`;
  }
  const when = award.split ? `${award.year} ${capitalize(award.split.replace(/-/g, " "))}` : String(award.year);
  return `${when} · ${competitionLabel(award.league)} · ${AWARD_LABELS[award.award] ?? award.award} (${teamLabel(award.team)})`;
}

function sortAwards(list: DisplayAward[]) {
  // An descrescător; în an, split-ul cel mai recent primul (premiile pe an, fără split, la final de an); apoi importanța.
  const splitRank = (award: DisplayAward) => (award.split ? SPLIT_RANK[award.split] ?? 1 : 3);
  return [...list].sort((a, b) => b.year - a.year || splitRank(b) - splitRank(a) || AWARD_RANK[a.award] - AWARD_RANK[b.award]);
}

function AwardList({ title, awards }: { title: string; awards: DisplayAward[] }) {
  return (
    <div className="flex flex-col gap-[6px]">
      <p className="uppercase text-[var(--text-primary)]" style={{ fontSize: 13, lineHeight: "16px", fontWeight: 600, letterSpacing: "0.04em" }}>
        {title}
      </p>
      {awards.length === 0 ? (
        <p className="text-[var(--text-secondary)]" style={{ fontSize: 13, lineHeight: "20px" }}>
          —
        </p>
      ) : (
        <ul className="flex flex-col gap-[4px]">
          {awards.map((award, index) => (
            <li
              key={`${award.award}-${award.year}-${award.split ?? ""}-${award.league.id}-${index}`}
              className="flex items-center gap-[8px] text-[var(--text-secondary)]"
              style={{ fontSize: 13, lineHeight: "20px", fontWeight: award.award === "champion" ? 600 : 500 }}
            >
              <span style={{ color: award.award === "champion" ? "var(--text-highlight)" : undefined }}>{formatAward(award)}</span>
              {award.inGame ? (
                <span
                  className="uppercase"
                  title="Won in this save"
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: "0.06em",
                    padding: "0 6px",
                    borderRadius: 4,
                    border: "1px solid var(--border-default)",
                    color: "var(--text-muted)",
                  }}
                >
                  in-game
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function PlayerAwardsTab({ player, inGameAwards }: { player: Player; inGameAwards: AwardRecord[] }) {
  const awards = useMemo<DisplayAward[]>(
    () => [
      ...(player.awards ?? []).map((award) => ({ ...award, inGame: false })),
      ...inGameAwards
        .filter((award) => award.playerId === player.id)
        .map((award) => ({ award: award.award, league: award.league, year: award.year, split: award.split, team: award.team, inGame: true })),
    ],
    [inGameAwards, player],
  );
  const international = useMemo(() => sortAwards(awards.filter((award) => award.league.type === "international")), [awards]);
  const regional = useMemo(() => sortAwards(awards.filter((award) => award.league.type === "league")), [awards]);
  const count = (list: DisplayAward[], kinds: PlayerAwardKind[]) => list.filter((award) => kinds.includes(award.award)).length;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[16px]">
      <p className="uppercase text-[var(--text-secondary)]" style={{ fontSize: 12, lineHeight: "16px", fontWeight: 700, letterSpacing: "0.06em" }}>
        International titles: <span className="text-[var(--text-primary)]">{count(international, ["champion"])}</span>
        {"  ·  "}Regional titles: <span className="text-[var(--text-primary)]">{count(regional, ["champion"])}</span>
        {"  ·  "}MVPs: <span className="text-[var(--text-primary)]">{count(awards, MVP_AWARDS)}</span>
      </p>
      <AwardList title="International" awards={international} />
      <AwardList title="Regional" awards={regional} />
    </div>
  );
}
