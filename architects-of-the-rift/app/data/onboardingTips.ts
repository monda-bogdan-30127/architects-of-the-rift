// ONBOARDING §3 — sfaturile din primul sezon (coach marks), în ordinea în care userul ajunge la ecrane. Fiecare sfat are
// unul sau mai mulți pași; un pas stă lângă elementul cu `data-coach="<anchor>"` (centrat dacă elementul nu e pe ecran).
// `terms` trimit la glosar (verificate de scripts/glossary-links.ts).

type OnboardingStep = { anchor?: string; title: string; text: string; terms?: string[] };
export type OnboardingTip = { id: string; steps: OnboardingStep[]; terms: string[] };

const tip = (id: string, steps: OnboardingStep[]): OnboardingTip => ({
  id,
  steps,
  terms: [...new Set(steps.flatMap((step) => step.terms ?? []))],
});

export const ONBOARDING_TIPS: readonly OnboardingTip[] = [
  tip("choose-team", [
    {
      anchor: "region",
      title: "Your league",
      text: "The region you picked is your league: it sets your schedule, your opponents, your Roster Points budget and which players count as imports.",
      terms: ["league-format", "roster-points", "imports"],
    },
    {
      anchor: "team-grid",
      title: "Choose a team",
      text: "Pick the team you will manage. Depending on your game setup, you then draft its starting five or start with its real lineup.",
      terms: ["game-setup"],
    },
  ]),
  tip("build-roster", [
    {
      anchor: "player-table",
      title: "Build your roster",
      text: "Pick one player for each role. Taking a player from another team swaps them with your player in that role (a created team's rivals sign a free agent instead). Hover a player to preview their traits and champion pool.",
      terms: ["traits", "ovr", "created-team"],
    },
    {
      anchor: "left-rp",
      title: "Roster Points",
      text: "Every player costs Roster Points. With the budget on, your five starters must fit in it, so a star in one role means saving in another.",
      terms: ["roster-points"],
    },
    {
      anchor: "imports",
      title: "Imports",
      text: "Players from outside your league are imports. Your starting five can have at most 2 of them.",
      terms: ["imports"],
    },
    {
      anchor: "team-fit",
      title: "Team Fit",
      text: "Team Fit reads your players' traits together and warns about conflicts, like too many players who want resources. When all five roles are filled, press READY.",
      terms: ["team-fit", "traits-resources"],
    },
  ]),
  tip("dashboard", [
    {
      anchor: "schedule",
      title: "Your season",
      text: "This is your league's schedule. Series are played in order, one at a time; the highlighted card is the series up next.",
      terms: ["league-format", "best-of"],
    },
    {
      anchor: "play",
      title: "Play your series",
      text: "PLAY opens the draft for your series: you pick and ban, and the match is simulated from your draft. Other series are resolved with SIMULATE.",
      terms: ["play-simulate", "draft-phases"],
    },
    {
      anchor: "batch",
      title: "Simulate in batches",
      text: "This button simulates the rest of the round, or everything up to your next match, so you don't have to click every series.",
      terms: ["play-simulate"],
    },
    {
      anchor: "road-to",
      title: "Road to",
      text: "Road to shows the race for the playoffs and for the next international tournament, in every league.",
      terms: ["road-to", "internationals"],
    },
  ]),
  tip("first-draft", [
    {
      anchor: "draft-title",
      title: "The draft",
      text: "Bans and picks alternate between blue and red side. The title says whose turn it is. Every series is Fearless: a champion played once is gone for the rest of the series.",
      terms: ["draft-phases", "blue-red-side", "fearless"],
    },
    {
      anchor: "draft-team",
      title: "Your players",
      text: "Your five players and their traits. While you pick, trait chips turn green when the champion suits the player and red when it doesn't; filter by role to see your player's mastery on every champion.",
      terms: ["traits", "champion-mastery"],
    },
    {
      anchor: "draft-details",
      title: "Warnings and details",
      text: "Warnings under your players show what the composition still needs, such as frontline or damage in a phase. DETAILS adds Team Attributes, how clear your identity is, and more on each champion.",
      terms: ["team-attributes", "needs", "damage-phases", "comp-identity"],
    },
    {
      anchor: "lock-in",
      title: "Lock in",
      text: "Select a champion in the grid and press LOCK IN on your turn. Hover a champion to see what it offers, needs and counters. Picks fill your slots in pick order, like in pro play. After the last pick, use SWAP to put each champion in its role.",
      terms: ["counters"],
    },
  ]),
  // GAME_SETUP §3: primul draft în Hard (fără DETAILS, avertismente și detalii la campioni).
  tip("first-draft-hard", [
    {
      anchor: "draft-title",
      title: "The draft",
      text: "Bans and picks alternate between blue and red side. The title says whose turn it is. Every series is Fearless: a champion played once is gone for the rest of the series.",
      terms: ["draft-phases", "blue-red-side", "fearless"],
    },
    {
      anchor: "draft-team",
      title: "Your players",
      text: "Your five players and their traits. In Hard, the draft shows only champion names and roles: you judge what each pick brings. Filter by role to see your player's mastery on every champion, or right-click a champion.",
      terms: ["traits", "champion-mastery"],
    },
    {
      anchor: "lock-in",
      title: "Lock in",
      text: "Select a champion in the grid and press LOCK IN on your turn. Picks fill your slots in pick order, like in pro play. After the last pick, use SWAP to put each champion in its role. The report after the game shows what worked.",
      terms: ["draft-pillars"],
    },
  ]),
  tip("first-result", [
    {
      anchor: "results-scoreboard",
      title: "The result",
      text: "Every player gets a score out of 10 for the game; the best player of the winning team is the Game MVP.",
      terms: ["player-score", "game-mvp"],
    },
    {
      anchor: "results-tabs",
      title: "Why it ended",
      text: "Why it ended shows which factors decided the game, and the Draft tab grades both drafts on four pillars.",
      terms: ["why-it-ended", "draft-pillars"],
    },
  ]),
  tip("regular-season-end", [
    {
      anchor: "awards",
      title: "Season awards",
      text: "The regular season is over: Season MVP, the All-Pro teams and Most Player of the Match come from the Award Race. They appear in each player's AWARDS tab.",
      terms: ["season-mvp", "all-pro", "most-potm", "award-race"],
    },
    {
      anchor: "to-playoffs",
      title: "Playoffs",
      text: "The top teams play a double-elimination playoff: in the upper bracket, a loss sends a team to the lower bracket instead of home.",
      terms: ["double-elimination", "league-format"],
    },
  ]),
  tip("international-qualification", [
    {
      anchor: "qualification",
      title: "International tournament",
      text: "After every split, the best teams of each league meet at an international tournament. Your playoff placing decided whether you qualified; if you didn't, the tournament is simulated and you can follow it.",
      terms: ["internationals", "first-stand", "msi", "worlds"],
    },
  ]),
  // SPIRIT_VOLATILITY §9: la primul slump, lângă TALK din dialogul de slump.
  tip("first-slump", [
    {
      anchor: "slump-talk",
      title: "A player in a slump",
      text: "A slump passes on its own after a few series. A talk shortens it: you get one per split with each player, here or in Rosters → Spirit Log.",
      terms: ["slump", "talk"],
    },
  ]),
];

export const getOnboardingTip = (id: string) => ONBOARDING_TIPS.find((entry) => entry.id === id);
