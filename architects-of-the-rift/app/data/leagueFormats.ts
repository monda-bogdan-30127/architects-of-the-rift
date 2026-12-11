// PLAYTEST_1_FIXES §7 — formatul ligilor. Sezonul regulat: single round robin, Bo3, fearless. Playoff-ul: double
// elimination, Bo5, cu 6 echipe (LEC, LCK, LCS) sau 8 (LPL). Programul, clasamentul, dialogurile de rundă și
// sfârșitul split-ului se derivă din configurația de aici și din `rift-series-state` (app/utils/leagueBracket.ts).
//
// Formatul vechi (double round robin + top 8 single elimination) rămâne doar pentru split-urile începute înainte de
// §7: un split început cu formatul vechi se termină cu formatul vechi (`rift-split-format-<index>`).

/** De unde vine o echipă într-un meci de playoff: locul din sezonul regulat, câștigătorul sau pierzătorul unui meci. */
export type BracketSource = { seed: number } | { winnerOf: string } | { loserOf: string };

export type BracketMatchTemplate = {
  /** Cheia meciului, în id-ul seriei: `<regiune>-playoff-<key>-<stânga>-<dreapta>`. */
  key: string;
  /** Runda de program: meciurile unei runde se joacă împreună și au un singur dialog de rezultate. */
  round: number;
  bracket: "upper" | "lower" | "grand" | "single";
  /** Afișat pe card și în dialog: „Upper Round 1”, „Grand Final”. */
  label: string;
  left: BracketSource;
  right: BracketSource;
};

export type BracketTemplate = {
  /** `gsl-4`, `single-4`, `single-8`: turneele internaționale (app/data/internationalFormats.ts). */
  id: "double-6" | "double-8" | "legacy-single-8" | "gsl-4" | "single-4" | "single-8";
  teams: number;
  matches: BracketMatchTemplate[];
  /** Cheia meciului care decide campioana. */
  finalKey: string;
  /** Numele rundelor de program (index = round − 1), pentru dialog și antet. */
  roundLabels: string[];
};

export type RegularSeasonFormat = { legs: 1 | 2; bestOf: 3 };

export type LeagueFormat = {
  regularSeason: RegularSeasonFormat;
  playoffBestOf: 5;
  bracket: BracketTemplate;
};

const seed = (n: number): BracketSource => ({ seed: n });
const winnerOf = (key: string): BracketSource => ({ winnerOf: key });
const loserOf = (key: string): BracketSource => ({ loserOf: key });

/** 6 echipe, ca LEC / LCS 2026: locurile 1–4 au două vieți, 5–6 una. */
export const DOUBLE_ELIMINATION_6: BracketTemplate = {
  id: "double-6",
  teams: 6,
  finalKey: "gf",
  roundLabels: ["Upper Round 1", "Upper Final & Lower Round 1", "Lower Round 2", "Lower Final", "Grand Final"],
  matches: [
    { key: "ub-r1-m1", round: 1, bracket: "upper", label: "Upper Round 1", left: seed(1), right: seed(4) },
    { key: "ub-r1-m2", round: 1, bracket: "upper", label: "Upper Round 1", left: seed(2), right: seed(3) },
    { key: "ub-final", round: 2, bracket: "upper", label: "Upper Final", left: winnerOf("ub-r1-m1"), right: winnerOf("ub-r1-m2") },
    { key: "lb-r1-m1", round: 2, bracket: "lower", label: "Lower Round 1", left: loserOf("ub-r1-m1"), right: seed(6) },
    { key: "lb-r1-m2", round: 2, bracket: "lower", label: "Lower Round 1", left: loserOf("ub-r1-m2"), right: seed(5) },
    { key: "lb-r2", round: 3, bracket: "lower", label: "Lower Round 2", left: winnerOf("lb-r1-m1"), right: winnerOf("lb-r1-m2") },
    { key: "lb-final", round: 4, bracket: "lower", label: "Lower Final", left: loserOf("ub-final"), right: winnerOf("lb-r2") },
    { key: "gf", round: 5, bracket: "grand", label: "Grand Final", left: winnerOf("ub-final"), right: winnerOf("lb-final") },
  ],
};

/**
 * 8 echipe (LPL), double elimination standard. În Lower Round 2 pierzătorii din Upper Round 2 intră încrucișat
 * (pierzătorul din UB-R2-M2 cu câștigătorul din LB-R1-M1), ca să nu se repete un meci din Upper Round 1.
 */
export const DOUBLE_ELIMINATION_8: BracketTemplate = {
  id: "double-8",
  teams: 8,
  finalKey: "gf",
  roundLabels: ["Upper Round 1", "Upper Round 2 & Lower Round 1", "Upper Final & Lower Round 2", "Lower Round 3", "Lower Final", "Grand Final"],
  matches: [
    { key: "ub-r1-m1", round: 1, bracket: "upper", label: "Upper Round 1", left: seed(1), right: seed(8) },
    { key: "ub-r1-m2", round: 1, bracket: "upper", label: "Upper Round 1", left: seed(4), right: seed(5) },
    { key: "ub-r1-m3", round: 1, bracket: "upper", label: "Upper Round 1", left: seed(2), right: seed(7) },
    { key: "ub-r1-m4", round: 1, bracket: "upper", label: "Upper Round 1", left: seed(3), right: seed(6) },
    { key: "ub-r2-m1", round: 2, bracket: "upper", label: "Upper Round 2", left: winnerOf("ub-r1-m1"), right: winnerOf("ub-r1-m2") },
    { key: "ub-r2-m2", round: 2, bracket: "upper", label: "Upper Round 2", left: winnerOf("ub-r1-m3"), right: winnerOf("ub-r1-m4") },
    { key: "lb-r1-m1", round: 2, bracket: "lower", label: "Lower Round 1", left: loserOf("ub-r1-m1"), right: loserOf("ub-r1-m2") },
    { key: "lb-r1-m2", round: 2, bracket: "lower", label: "Lower Round 1", left: loserOf("ub-r1-m3"), right: loserOf("ub-r1-m4") },
    { key: "ub-final", round: 3, bracket: "upper", label: "Upper Final", left: winnerOf("ub-r2-m1"), right: winnerOf("ub-r2-m2") },
    { key: "lb-r2-m1", round: 3, bracket: "lower", label: "Lower Round 2", left: loserOf("ub-r2-m2"), right: winnerOf("lb-r1-m1") },
    { key: "lb-r2-m2", round: 3, bracket: "lower", label: "Lower Round 2", left: loserOf("ub-r2-m1"), right: winnerOf("lb-r1-m2") },
    { key: "lb-r3", round: 4, bracket: "lower", label: "Lower Round 3", left: winnerOf("lb-r2-m1"), right: winnerOf("lb-r2-m2") },
    { key: "lb-final", round: 5, bracket: "lower", label: "Lower Final", left: loserOf("ub-final"), right: winnerOf("lb-r3") },
    { key: "gf", round: 6, bracket: "grand", label: "Grand Final", left: winnerOf("ub-final"), right: winnerOf("lb-final") },
  ],
};

/** Formatul de dinainte de §7 (top 8, single elimination), doar pentru split-urile începute cu el. Id-urile vechi. */
export const LEGACY_SINGLE_ELIMINATION_8: BracketTemplate = {
  id: "legacy-single-8",
  teams: 8,
  finalKey: "final",
  roundLabels: ["Quarterfinals", "Semifinals", "Final"],
  matches: [
    { key: "qf1", round: 1, bracket: "single", label: "Quarterfinal", left: seed(1), right: seed(8) },
    { key: "qf2", round: 1, bracket: "single", label: "Quarterfinal", left: seed(2), right: seed(7) },
    { key: "qf3", round: 1, bracket: "single", label: "Quarterfinal", left: seed(3), right: seed(6) },
    { key: "qf4", round: 1, bracket: "single", label: "Quarterfinal", left: seed(4), right: seed(5) },
    { key: "sf1", round: 2, bracket: "single", label: "Semifinal", left: winnerOf("qf1"), right: winnerOf("qf3") },
    { key: "sf2", round: 2, bracket: "single", label: "Semifinal", left: winnerOf("qf2"), right: winnerOf("qf4") },
    { key: "final", round: 3, bracket: "single", label: "Final", left: winnerOf("sf1"), right: winnerOf("sf2") },
  ],
};

const STANDARD: Omit<LeagueFormat, "bracket"> = { regularSeason: { legs: 1, bestOf: 3 }, playoffBestOf: 5 };

export const LEAGUE_FORMATS: Record<string, LeagueFormat> = {
  lec: { ...STANDARD, bracket: DOUBLE_ELIMINATION_6 },
  lck: { ...STANDARD, bracket: DOUBLE_ELIMINATION_6 },
  lcs: { ...STANDARD, bracket: DOUBLE_ELIMINATION_6 },
  lpl: { ...STANDARD, bracket: DOUBLE_ELIMINATION_8 },
};

export const LEGACY_LEAGUE_FORMAT: LeagueFormat = {
  regularSeason: { legs: 2, bestOf: 3 },
  playoffBestOf: 5,
  bracket: LEGACY_SINGLE_ELIMINATION_8,
};

export type SplitFormatMode = "current" | "legacy";

export function getLeagueFormat(region: string, mode: SplitFormatMode = "current"): LeagueFormat {
  if (mode === "legacy") return LEGACY_LEAGUE_FORMAT;
  return LEAGUE_FORMATS[region.toLowerCase()] ?? { ...STANDARD, bracket: DOUBLE_ELIMINATION_6 };
}

/** Textul din dashboard, generat din configurație. */
export function describeLeagueFormat(region: string, mode: SplitFormatMode = "current"): string[] {
  const format = getLeagueFormat(region, mode);
  const roundRobin = format.regularSeason.legs === 1 ? "a single round robin" : "a double round robin";
  // Câte locuri încep în upper bracket (au două vieți).
  const upperSeeds = format.bracket.matches
    .filter((match) => match.bracket === "upper")
    .flatMap((match) => [match.left, match.right])
    .filter((source) => "seed" in source).length;
  const playoff =
    format.bracket.id === "legacy-single-8"
      ? `the top ${format.bracket.teams} teams qualify for a single-elimination Playoff`
      : upperSeeds < format.bracket.teams
        ? `the top ${format.bracket.teams} teams qualify for a double-elimination Playoff (places 1–${upperSeeds} start in the upper bracket, ${upperSeeds + 1}–${format.bracket.teams} in the lower)`
        : `the top ${format.bracket.teams} teams qualify for a double-elimination Playoff`;
  return [
    `The regular season is ${roundRobin}, every series Best of ${format.regularSeason.bestOf}, and ${playoff}.`,
    `The Playoff series are Best of ${format.playoffBestOf}.`,
    "All series are played in a Fearless format (once a champion is played in a game, it is blocked for the rest of the series).",
    "Good luck and create your dynasty!",
  ];
}

/**
 * UI_FIXES_2 A3: rezumatul pe un rând din antetul programului, generat din aceeași configurație, de exemplu
 * „Single round robin · Bo3 · Top 6 to double-elimination playoffs (Bo5) · Fearless”.
 */
export function summarizeLeagueFormat(region: string, mode: SplitFormatMode = "current"): string {
  const format = getLeagueFormat(region, mode);
  const roundRobin = format.regularSeason.legs === 1 ? "Single round robin" : "Double round robin";
  const elimination = format.bracket.id === "legacy-single-8" ? "single-elimination" : "double-elimination";
  return [
    roundRobin,
    `Bo${format.regularSeason.bestOf}`,
    `Top ${format.bracket.teams} to ${elimination} playoffs (Bo${format.playoffBestOf})`,
    "Fearless",
  ].join(" · ");
}
