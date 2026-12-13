// INTERNATIONALS §4 — formatele turneelor internaționale (First Stand, MSI, Worlds), doar cu ligile din joc.
// Logica (calificare, trageri la sorți, Swiss, clasamentul regiunilor) e în app/utils/internationalBracket.ts.

import type { BracketSource, BracketTemplate } from "./leagueFormats";
import { DOUBLE_ELIMINATION_8 } from "./leagueFormats";

export type InternationalId = "first-stand" | "msi" | "worlds";
export type InternationalRegion = "lck" | "lpl" | "lec" | "lcs";

/** Ordinea fixă a regiunilor, folosită doar ca ultimă departajare (după rezultate). */
export const INTERNATIONAL_REGIONS: InternationalRegion[] = ["lck", "lpl", "lec", "lcs"];

/** Etapele, în ordinea din turneu. Taburile din calendar (§5.2) vin de aici. */
export type InternationalPhase = "groups" | "knockout" | "play-in" | "bracket" | "swiss";

const seed = (n: number): BracketSource => ({ seed: n });
const winnerOf = (key: string): BracketSource => ({ winnerOf: key });
const loserOf = (key: string): BracketSource => ({ loserOf: key });

/**
 * GSL (dublă eliminare cu 4 echipe): grupele de la First Stand și Play-In-ul de la MSI.
 * Winners' Match → locul 1, Decider → locurile 2 și 3, Elimination Match → locul 4.
 */
export const GSL_4: BracketTemplate = {
  id: "gsl-4",
  teams: 4,
  finalKey: "decider",
  roundLabels: ["Opening Matches", "Winners' & Elimination Matches", "Decider"],
  matches: [
    { key: "open-m1", round: 1, bracket: "upper", label: "Opening Match", left: seed(1), right: seed(4) },
    { key: "open-m2", round: 1, bracket: "upper", label: "Opening Match", left: seed(2), right: seed(3) },
    { key: "winners", round: 2, bracket: "upper", label: "Winners' Match", left: winnerOf("open-m1"), right: winnerOf("open-m2") },
    { key: "elimination", round: 2, bracket: "lower", label: "Elimination Match", left: loserOf("open-m1"), right: loserOf("open-m2") },
    { key: "decider", round: 3, bracket: "lower", label: "Decider", left: loserOf("winners"), right: winnerOf("elimination") },
  ],
};

/** Knockout-ul de la First Stand: semifinale (seed 1–2, seed 3–4), apoi finala. */
export const SINGLE_ELIMINATION_4: BracketTemplate = {
  id: "single-4",
  teams: 4,
  finalKey: "final",
  roundLabels: ["Semifinals", "Final"],
  matches: [
    { key: "sf1", round: 1, bracket: "single", label: "Semifinal", left: seed(1), right: seed(2) },
    { key: "sf2", round: 1, bracket: "single", label: "Semifinal", left: seed(3), right: seed(4) },
    { key: "final", round: 2, bracket: "single", label: "Final", left: winnerOf("sf1"), right: winnerOf("sf2") },
  ],
};

/**
 * Knockout-ul de la Worlds: sferturile 1–2 și 3–4 dau prima semifinală, 5–6 și 7–8 a doua. Seed-urile sunt pozițiile
 * din tablou după tragerea la sorți (cele două echipe cu 3-0 pe pozițiile 1 și 5, în jumătăți diferite).
 */
export const SINGLE_ELIMINATION_8: BracketTemplate = {
  id: "single-8",
  teams: 8,
  finalKey: "final",
  roundLabels: ["Quarterfinals", "Semifinals", "Final"],
  matches: [
    { key: "qf1", round: 1, bracket: "single", label: "Quarterfinal", left: seed(1), right: seed(2) },
    { key: "qf2", round: 1, bracket: "single", label: "Quarterfinal", left: seed(3), right: seed(4) },
    { key: "qf3", round: 1, bracket: "single", label: "Quarterfinal", left: seed(5), right: seed(6) },
    { key: "qf4", round: 1, bracket: "single", label: "Quarterfinal", left: seed(7), right: seed(8) },
    { key: "sf1", round: 2, bracket: "single", label: "Semifinal", left: winnerOf("qf1"), right: winnerOf("qf2") },
    { key: "sf2", round: 2, bracket: "single", label: "Semifinal", left: winnerOf("qf3"), right: winnerOf("qf4") },
    { key: "final", round: 3, bracket: "single", label: "Final", left: winnerOf("sf1"), right: winnerOf("sf2") },
  ],
};

export type SwissFormat = {
  teams: 16;
  rounds: 5;
  winsToAdvance: 3;
  lossesToExit: 3;
  /** Bo1, dar Bo3 când oricare echipă poate trece sau ieși (are deja 2 victorii sau 2 înfrângeri). */
  bestOf: 1;
  decisiveBestOf: 3;
};

export type InternationalFormat = {
  id: InternationalId;
  name: string;
  /** Split-ul după care se joacă. */
  afterSplit: "winter" | "spring" | "summer";
  /** Locurile din fiecare ligă (locul 1..n din playoff, §4.1). */
  slots: Record<InternationalRegion, number>;
  teams: number;
  phases: { key: InternationalPhase; tab: string }[];
  /** Formatul eliminatoriilor (grupe / Play-In / knockout); Swiss-ul e Bo1/Bo3. */
  bestOf: 5;
};

export const FIRST_STAND: InternationalFormat = {
  id: "first-stand",
  name: "First Stand",
  afterSplit: "winter",
  slots: { lck: 2, lpl: 2, lec: 2, lcs: 2 },
  teams: 8,
  phases: [
    { key: "groups", tab: "GROUPS" },
    { key: "knockout", tab: "KNOCKOUT" },
  ],
  bestOf: 5,
};

export const MSI: InternationalFormat = {
  id: "msi",
  name: "MSI",
  afterSplit: "spring",
  slots: { lck: 3, lpl: 3, lec: 2, lcs: 2 },
  teams: 10,
  phases: [
    { key: "play-in", tab: "PLAY-IN" },
    { key: "bracket", tab: "BRACKET" },
  ],
  bestOf: 5,
};

export const WORLDS: InternationalFormat = {
  id: "worlds",
  name: "Worlds",
  afterSplit: "summer",
  // Plus câștigătoarea MSI și locul în plus pentru cea mai bună altă regiune de la MSI (§4.4).
  slots: { lck: 4, lpl: 4, lec: 3, lcs: 3 },
  teams: 16,
  phases: [
    { key: "swiss", tab: "SWISS" },
    { key: "knockout", tab: "KNOCKOUT" },
  ],
  bestOf: 5,
};

export const SWISS_FORMAT: SwissFormat = { teams: 16, rounds: 5, winsToAdvance: 3, lossesToExit: 3, bestOf: 1, decisiveBestOf: 3 };

/** Grupele de la First Stand: [regiune, locul în ligă]. În anii impari LCK și LPL își schimbă locurile. */
export const FIRST_STAND_GROUPS: { name: "A" | "B"; teams: [InternationalRegion, number][] }[] = [
  { name: "A", teams: [["lpl", 1], ["lck", 2], ["lec", 1], ["lcs", 2]] },
  { name: "B", teams: [["lck", 1], ["lpl", 2], ["lec", 2], ["lcs", 1]] },
];

/** MSI: câte locuri 2 merg direct în Bracket Stage (primele regiuni din clasamentul First Stand). */
export const MSI_DIRECT_SECOND_SEEDS = 2;
/** MSI: regiunile ale căror locuri 3 joacă Play-In-ul. */
export const MSI_PLAY_IN_THIRD_SEEDS: InternationalRegion[] = ["lck", "lpl"];
export const MSI_BRACKET: BracketTemplate = DOUBLE_ELIMINATION_8;

export const INTERNATIONAL_FORMATS: Record<InternationalId, InternationalFormat> = {
  "first-stand": FIRST_STAND,
  msi: MSI,
  worlds: WORLDS,
};

export const INTERNATIONAL_AFTER_SPLIT: Record<"winter" | "spring" | "summer", InternationalId> = {
  winter: "first-stand",
  spring: "msi",
  summer: "worlds",
};

/** Rezumatul pe un rând din antetul calendarului (§5.2), ca `summarizeLeagueFormat`. */
export function summarizeInternationalFormat(id: InternationalId): string {
  switch (id) {
    case "first-stand":
      return "8 teams · Two GSL groups (Bo5) · Single-elimination knockout (Bo5) · Fearless";
    case "msi":
      return "10 teams · GSL Play-In (Bo5) · Double-elimination bracket of 8 (Bo5) · Fearless";
    case "worlds":
      return "16 teams · Swiss Stage (Bo1, Bo3 when advancing or eliminating) · Knockout (Bo5) · Fearless";
  }
}

/** Textul lung din dashboard, din aceeași configurație. */
export function describeInternationalFormat(id: InternationalId): string[] {
  const format = INTERNATIONAL_FORMATS[id];
  const slots = (["lck", "lpl", "lec", "lcs"] as InternationalRegion[]).map((region) => `${region.toUpperCase()} ${format.slots[region]}`).join(", ");
  const fearless = "All series are played in a Fearless format (once a champion is played in a game, it is blocked for the rest of the series).";
  switch (id) {
    case "first-stand":
      return [
        `${format.name} brings together the top ${format.slots.lck} teams of every league (${slots}).`,
        "Two groups of four play a GSL format: the Winners' Match winner finishes 1st, the Decider sends one team through as 2nd, and the other two go home.",
        "The top two of each group meet in a single-elimination knockout: semifinals and the final. Every series is Best of 5.",
        fearless,
      ];
    case "msi":
      return [
        `${format.name} hosts ${format.teams} teams (${slots}).`,
        `The four league champions and the 2nd seeds of the best ${MSI_DIRECT_SECOND_SEEDS} First Stand regions go straight to the Bracket Stage.`,
        "The other four teams play a GSL Play-In: two of them reach the Bracket Stage, a double-elimination bracket of 8. Every series is Best of 5.",
        "The MSI champion qualifies for Worlds, and the best other region at MSI earns an extra Worlds slot.",
        fearless,
      ];
    case "worlds":
      return [
        `${format.name} hosts ${format.teams} teams (${slots}, plus the MSI champion and one extra slot for the best other MSI region).`,
        "The Swiss Stage pairs teams with the same record each round: three wins advance, three losses go home. Series are Best of 1, or Best of 3 when a team can advance or be eliminated.",
        "The 8 survivors play a single-elimination Knockout. Every Knockout series is Best of 5.",
        fearless,
      ];
  }
}

/** Câte serii are fiecare turneu (progresul simulării pe ecranul „Preparing”): grupe 2 × 5 + 3; Play-In 5 + 14; Swiss 33 + 7. */
export const INTERNATIONAL_SERIES_COUNT: Record<InternationalId, number> = {
  "first-stand": 2 * GSL_4.matches.length + SINGLE_ELIMINATION_4.matches.length,
  msi: GSL_4.matches.length + MSI_BRACKET.matches.length,
  worlds: 8 + 8 + 8 + 6 + 3 + SINGLE_ELIMINATION_8.matches.length,
};

/** „MSI 2027”. */
export const formatInternationalLabel = (id: InternationalId, year: number) => `${INTERNATIONAL_FORMATS[id].name} ${year}`;
