# Architects of the Rift

A League of Legends esports management game that runs in the browser. You take over a team in one of the four major
leagues (LCK, LPL, LEC, LCS), build its roster, and run every draft yourself, picks and bans, against an
AI that drafts by the same rules. Matches are simulated from the drafts, the players' stats, traits and morale. Seasons
span three splits, playoffs, and the international events (First Stand, MSI, Worlds), and everything is saved in the
browser's localStorage.

## Running it

Node 24 (the version CI uses).

```bash
npm ci            # install the exact dependency versions from package-lock.json
npm run dev       # development server on http://localhost:3000
npm run build     # production build
npm start         # serve the production build
```

## Scripts

Every script under `scripts/` runs with `npx tsx scripts/<name>.ts` (tsx is a dev dependency).

**Checks, run on every push by `.github/workflows/check.yml`:**

| Command | What it does |
|---|---|
| `npm run check` | typecheck, lint, the data validators and the fast format / storage tests |
| `npm test` | draft scenarios, plus the simulation fingerprint and the multi-split hash compared with `scripts/baselines/` (~5 min) |
| `npm run baselines:update` | rewrites the baselines: only for an intentional change to the simulation, in the same commit, saying why |
| `npm run knip` | unused files, exports and dependencies |

**Data validators** (both part of `check`): `npm run validate:matchups` (champion role data and matchups),
`npm run validate:players` (nationalities and resident regions).

**Calibration** (reports under `scripts/.calibration/`, not committed):

| Script | What it measures |
|---|---|
| `draft-importance.ts --seed-tag s0` | how much the draft decides the match (draftPower correlation, equal-level, random-draft and favourite win rates); compare changes on the mean of 3 seeds (`s0`, `s1`, `s2`) |
| `kda-calibration.ts --games 600 --seed-tag s1` | generated K/D/A per role and champion type against Worlds 2026 |
| `series-calibration.ts` | Bo3 / Bo5 series: trait effects per game number |
| `draft-calibration.ts --games 300 --out <file>` | draft realism: identities, frontline, side-lane, damage warnings |
| `sim-fingerprint.ts` | deterministic hash of AI-vs-AI drafts and simulations (used by `npm test`) |
| `multi-split-hash.ts` | 7 LPL splits in a row with emulated localStorage, for changes that touch the save (used by `npm test`) |

## Where the data lives

- `app/data/champions/`: one file per champion (roles, matchups, composition attributes, damage by phase).
- `app/data/players.ts`, `championMasteryOverrides.ts`, `playerProfileOverrides.ts`, `newPlayers2027Champions.ts`:
  players, their stats and champion mastery.
- `app/data/teams.ts`, `regions.ts`, `leagueFormats.ts`, `internationalFormats.ts`: teams, leagues and formats.
- `public/`: team logos, player photos, music.

**Committing data:** changes to data files go in their own commit, after `npm run check`. Data alone can change the
simulation, so run `npm test` too; if the baselines move, the commit message says why, and the calibration is
redone once, after the whole set of changes.

## Specs

The design specs (DRAFT_REWORK, PLAYER_TRAITS, INTERNATIONALS, CLEANUP and the rest) live in a separate Claude project,
not in this repository. Commit messages cite them by name and section, for example `(STORAGE_COMPACTION §2)`.

## Legal

*Architects of the Rift was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games.
Riot Games does not endorse or sponsor this project. Team names, logos and player photos belong to their respective
owners. This is a free, non-commercial fan project.*
