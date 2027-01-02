// ONBOARDING §1 — glosarul: o intrare pe concept, singurul loc cu explicațiile din joc (tooltip-urile InfoTip, chip-urile
// de trait, pagina Help, sfaturile). Textele spun ce face conceptul în jocul ăsta, fără cifre care se schimbă la
// calibrare. Textele despre RP sunt date, ca să se poată schimba ușor (RP-ul poate deveni salarii).
//   - short: o propoziție (≤ ~140 de caractere), pentru tooltip;
//   - long: 2–5 propoziții, pentru pagina Help;
//   - seeAlso: alte id-uri din glosar; where: unde apare în joc.

import type { PlayerTraitId } from "@/app/types/playerTraits";

export type GlossarySection = "roster" | "draft" | "season" | "tournaments";

export const GLOSSARY_SECTIONS: { id: GlossarySection; title: string }[] = [
  { id: "roster", title: "Roster" },
  { id: "draft", title: "Draft" },
  { id: "season", title: "Season" },
  { id: "tournaments", title: "Tournaments" },
];

export type GlossaryEntry = {
  id: string;
  term: string;
  section: GlossarySection;
  short: string;
  long: string;
  seeAlso?: string[];
  where?: string;
};

/** Id-ul din glosar al unui trait de jucător („resource_hog” → „trait-resource-hog”). */
export const traitGlossaryId = (id: PlayerTraitId) => `trait-${id.replace(/_/g, "-")}`;

const TRAIT_ENTRIES: Record<PlayerTraitId, { short: string; long: string }> = {
  resource_hog: {
    short: "Wants gold, levels and jungle attention. Higher ceiling on carries, unhappy when starved.",
    long: "A Resource Hog plays best on carry champions that need gold, levels and jungle attention. Drafted onto a carry, they raise the team's ceiling; stuck on low-resource picks for several games, they get starved and their Spirit drops. Two or more hogs on one roster compete for the same resources, which Team Fit warns about.",
  },
  weakside_ready: {
    short: "Holds their lane alone with few resources and no jungle help.",
    long: "A Weakside Ready top laner or ADC holds lane without jungle help and on low-resource champions. They are the natural partner for a Resource Hog elsewhere on the map: someone has to take less so the carry can take more.",
  },
  enabler: {
    short: "Happy on low-resource picks that set up others: tanks, engage, utility.",
    long: "An Enabler jungler or mid laner is happy on tanks, engage and utility champions that set up teammates. Like Weakside Ready, they free resources for the team's carry without losing Spirit over it.",
  },
  roaming_support: {
    short: "Leaves lane to roam mid and jungle; the ADC has to hold bot alone.",
    long: "A Roaming Support leaves bot lane to help mid and the jungle. The map gets more pressure, but the ADC is alone more often, so a weakside-capable ADC fits best next to them.",
  },
  blind_safe: {
    short: "Loses little when picking first in their lane.",
    long: "A Blind-Pick Safe top or mid laner loses little when they have to pick before their lane opponent. You can draft them early without giving the enemy an easy counter-pick.",
  },
  counter_specialist: {
    short: "Shines when they pick after their lane opponent, struggles when they have to blind.",
    long: "A Counter-Pick Specialist top or mid laner gains the most from picking after their lane opponent and suffers when forced to pick first. Save their pick for late in the draft. Two of them on one roster means one will have to blind.",
  },
  versatile: {
    short: "Comfortable outside his main pool: C-grade picks hurt him much less.",
    long: "A Versatile player has played a wide pool of champions in real matches. Champions where his mastery is only C hurt him much less than they hurt other players, so bans and Fearless series cost him less. D-grade champions are still outside his pool.",
  },
  signature_player: {
    short: "Elite on their very best champions, noticeably weaker off them.",
    long: "A Signature Player is elite on their top-mastery champions and noticeably weaker on everything else. Opponents know it, so bans against them hurt more, especially in Fearless series where their best picks get used up.",
  },
  needs_setup: {
    short: "A carry who thrives when the team engages and peels for them, fades when left alone.",
    long: "A Needs Setup carry performs best when teammates bring engage and peel around them, and fades in compositions that leave them alone. Draft engage or protection next to them; Team Fit warns when nobody on the roster plays that way.",
  },
  self_sufficient: {
    short: "Makes their own plays. Doesn't need engage or peel around them.",
    long: "A Self-Sufficient player creates plays on their own and doesn't depend on engage or peel from teammates. They fit almost any composition.",
  },
  series_adapter: {
    short: "Reads opponents fast: gets better from game to game in a series.",
    long: "A Series Adapter improves from game to game as they read the opponent. They matter most in Bo3 and Bo5 series, and a roster with several of them gets stronger as the series goes on.",
  },
  fast_starter: {
    short: "Hits hardest in game 1, opponents adjust to them as the series goes on.",
    long: "A Fast Starter is at their best in game 1 and loses some of that edge as opponents adjust. Rosters built around them should aim to win the opener.",
  },
  matchup_resilient: {
    short: "Losing matchups hurt them much less.",
    long: "A Matchup Resilient player loses much less when their lane matchup is bad. They are safe to leave in a difficult lane while the team plays elsewhere.",
  },
  lane_dominator: {
    short: "Turns winning matchups into big leads.",
    long: "A Lane Dominator turns favourable lane matchups into large leads. Give them a counter-pick and they snowball; in losing matchups they behave like anyone else.",
  },
  shotcaller: {
    short: "Leads the team's calls. Best with followers, clashes with another shotcaller.",
    long: "A Shotcaller leads the team's macro decisions. They work best with Followers and good communication, and two shotcallers on one roster clash. When the team loses while communication is poor, their Spirit suffers.",
  },
  follower: {
    short: "Executes calls cleanly when someone leads.",
    long: "A Follower executes the team's calls cleanly when someone leads. They get more out of a confident leader, including a bigger Spirit lift from them.",
  },
  topside_jungler: {
    short: "Paths and plays for top and mid.",
    long: "A Topside Jungler spends their time around top and mid. A Resource Hog on that side of the map gets the attention they want; one on bot lane gets less.",
  },
  botside_jungler: {
    short: "Paths and plays for bot lane.",
    long: "A Botside Jungler spends their time around bot lane. A Resource Hog ADC gets the attention they want; carries on top side get less.",
  },
};

const TRAIT_TERMS: Record<PlayerTraitId, string> = {
  resource_hog: "Resource Hog",
  weakside_ready: "Weakside Ready",
  enabler: "Enabler",
  roaming_support: "Roaming Support",
  blind_safe: "Blind-Pick Safe",
  counter_specialist: "Counter-Pick Specialist",
  signature_player: "Signature Player",
  needs_setup: "Needs Setup",
  self_sufficient: "Self-Sufficient",
  series_adapter: "Series Adapter",
  fast_starter: "Fast Starter",
  matchup_resilient: "Matchup Resilient",
  lane_dominator: "Lane Dominator",
  versatile: "Versatile",
  shotcaller: "Shotcaller",
  follower: "Follower",
  topside_jungler: "Topside Jungler",
  botside_jungler: "Botside Jungler",
};

const TRAIT_FAMILY_OF: Record<PlayerTraitId, string> = {
  resource_hog: "traits-resources", weakside_ready: "traits-resources", enabler: "traits-resources", roaming_support: "traits-resources",
  blind_safe: "traits-draft", counter_specialist: "traits-draft", signature_player: "traits-draft", needs_setup: "traits-draft",
  self_sufficient: "traits-draft", series_adapter: "traits-draft", fast_starter: "traits-draft", matchup_resilient: "traits-draft",
  lane_dominator: "traits-draft", versatile: "traits-draft",
  shotcaller: "traits-macro", follower: "traits-macro", topside_jungler: "traits-macro", botside_jungler: "traits-macro",
};

const ENTRIES: GlossaryEntry[] = [
  // ─── Roster ───────────────────────────────────────────────────────────────
  {
    id: "roster-points",
    term: "Roster Points (RP)",
    section: "roster",
    short: "Your roster budget. Every player costs RP based on their stats; your five starters must fit in your region's budget.",
    long: "Each player has a Roster Points cost that grows with their stats: the best players cost the most. When you build your roster, the five starters together must fit in your league's RP budget, so you can't simply pick the five best players. Spending less on one role leaves room for a star in another. With Budget Off in the game setup there is no limit, and the roster builder shows the RP you used.",
    seeAlso: ["ovr", "imports", "game-setup"],
    where: "Build Your Roster",
  },
  {
    id: "imports",
    term: "Imports",
    section: "roster",
    short: "A player from outside your league's region. Your starting five can include at most 2 imports.",
    long: "A player is an import when none of their nationalities belongs to your league's region and they aren't a resident there. As in the real leagues, your starting five can have at most 2 imports; the roster builder marks them with an IMPORT badge and hides imports that no longer fit. AI teams aren't checked when you swap players with them, but the free agents a team signs to replace players taken by a new team keep it within the limit. Everyone else is a local player.",
    seeAlso: ["roster-points"],
    where: "Build Your Roster",
  },
  {
    id: "game-setup",
    term: "Game setup",
    section: "roster",
    short: "The choices you make at New Game: draft detail, team, roster, budget and league rosters. Only Tips can be changed later.",
    long: "Before choosing a region you pick how the career plays: Draft detail (Medium or Hard), your team (an existing one or one you create), your roster (draft a new one or keep the team's real lineup), the Roster Points budget (On or Off) and League rosters (real, or edited before the season). Presets set them all at once: Classic, Realistic, Sandbox and Challenge. The choices are locked into the save; the settings that differ from the default are shown under the dashboard title.",
    seeAlso: ["draft-detail", "created-team", "roster-points", "league-rosters"],
    where: "New Game",
  },
  {
    id: "created-team",
    term: "Created team",
    section: "roster",
    short: "A team you found yourself. It joins your league as an extra team, with your name, abbreviation, colour and logo.",
    long: "With Create your own you name a new team, pick its abbreviation, colour and an optional logo, then draft its five starters from every player in the game. It joins your league as one more team, so the league has an odd number of teams and every team gets a bye round. A team that loses a player to you signs a free agent in the same role: one of the same nationality if possible, otherwise a local player, the closest in level.",
    seeAlso: ["game-setup", "bye", "imports"],
    where: "New Game → Create your own",
  },
  {
    id: "league-rosters",
    term: "League rosters",
    section: "roster",
    short: "Real: every team starts with its real roster. Custom: you edit every team in all four leagues before the season.",
    long: "With Custom, the League Editor opens after New Game. Pick a player, then the slot to move them to: two players on the same role swap teams, and a free agent placed in a slot sends the starter to free agency. Every team keeps five starters, one per role, and at most 2 imports; there is no budget for AI teams. The rosters are locked when the season starts.",
    seeAlso: ["game-setup", "imports", "custom-player"],
    where: "New Game → League rosters → League Editor",
  },
  {
    id: "custom-player",
    term: "Custom player",
    section: "roster",
    short: "A player you made in Player Creator. Joins every new career as a free agent, with the stats, masteries and traits you chose.",
    long: "In Player Creator you set a player's name, photo, role, nationality, six stats (10 to 99), champion masteries and, if you want, up to three traits. The stats on the card are the ones the player plays with; next to OVR the form shows their real strength in early, mid and late game for that role, which matters for unusual profiles. Each new career gets a copy of your players as free agents: sign them in Build Your Roster or place them in any team in the League Editor. Changes in Player Creator apply to new careers only.",
    seeAlso: ["custom-tag", "league-rosters", "traits", "champion-mastery"],
    where: "Start screen and New Game → Player Creator",
  },
  {
    id: "custom-tag",
    term: "CUSTOM tag",
    section: "roster",
    short: "Marks a player created in Player Creator.",
    long: "The CUSTOM tag appears next to players you made in Player Creator: in the League Editor, Build Your Roster and Rosters. They play by the same rules as everyone else.",
    seeAlso: ["custom-player"],
    where: "League Editor, Build Your Roster, Rosters",
  },
  {
    id: "ovr",
    term: "OVR / Rating",
    section: "roster",
    short: "A player's overall rating: the average of their six stats.",
    long: "OVR is the simple average of a player's six stats (Mechanics, Macro, Teamfighting, Clutch, Consistency, IQ). It is a quick summary for comparing players; in matches each stat matters on its own, and so do champion mastery, traits and Spirit.",
    seeAlso: ["player-stats", "roster-points"],
    where: "Build Your Roster, Rosters, draft",
  },
  {
    id: "player-stats",
    term: "Player stats",
    section: "roster",
    short: "Mechanics, Macro, Teamfighting, Clutch, Consistency and IQ: the six ratings that drive a player's performance.",
    long: "Every player has six stats. Mechanics is individual skill, Macro is map play, Teamfighting is play in fights, Clutch is performance in decisive moments, Consistency is how steady they are from game to game, and IQ is game understanding. They feed the match simulation together with champion mastery, traits and Spirit.",
    seeAlso: ["ovr", "comms"],
    where: "Rosters, Build Your Roster",
  },
  {
    id: "comms",
    term: "Comms",
    section: "roster",
    short: "How well a player talks and coordinates with the team. Affects teamfights and clutch moments.",
    long: "Comms (Poor, Average, Good, Elite) describes how well a player communicates. Good communication helps teamfights and clutch moments, and Team Fit shows the team's average. A Shotcaller needs it: when the team loses with poor communication, their calls get ignored.",
    seeAlso: ["team-fit", "trait-shotcaller"],
    where: "Rosters, Build Your Roster",
  },
  {
    id: "champion-mastery",
    term: "Champion mastery",
    section: "roster",
    short: "How well a player plays each champion, from SS (signature) to F (doesn't play it).",
    long: "Every player has a grade on each champion: SS, S, A, B, C, D or F. Higher grades play better in matches and are more comfortable; C and D picks perform worse and, over several games, frustrate the player. F means the player doesn't play that champion at all. With a role filter on, the draft shows each champion's grade for your player in that role.",
    seeAlso: ["spirit", "trait-signature-player"],
    where: "Rosters → Champion Mastery, draft",
  },
  {
    id: "traits",
    term: "Traits",
    section: "roster",
    short: "Up to 3 player traits that change how the player wants to be drafted and played. They have real effects in matches.",
    long: "Traits describe how a player plays: how many resources they want, how they handle the draft and series, and how they behave in macro. Each trait has effects in the draft, the match and Spirit. A player has at most three traits and at most two from the same family; a ● marks a strong trait.",
    seeAlso: ["traits-resources", "traits-draft", "traits-macro", "team-fit"],
    where: "Rosters, Build Your Roster, draft player cards",
  },
  {
    id: "traits-resources",
    term: "Resource traits",
    section: "roster",
    short: "Resource Hog, Weakside Ready, Enabler, Roaming Support: who takes gold and attention, and who plays without it.",
    long: "Resource traits decide how the team splits gold, levels and jungle attention. A Resource Hog wants it; Weakside Ready and Enabler players are fine without it; a Roaming Support leaves bot lane. A good roster has a clear split, which Team Fit shows.",
    seeAlso: ["trait-resource-hog", "trait-weakside-ready", "trait-enabler", "trait-roaming-support", "team-fit"],
  },
  {
    id: "traits-draft",
    term: "Draft & series traits",
    section: "roster",
    short: "Traits about pick order, team support, matchups and how the player changes during a series.",
    long: "Draft & series traits matter in the draft and over a series: whether a player can pick blind or needs to counter-pick, depends on their team or plays alone, is dangerous in winning matchups or safe in losing ones, and starts strong or improves game after game.",
    seeAlso: ["trait-blind-safe", "trait-counter-specialist", "trait-signature-player", "trait-series-adapter", "trait-fast-starter"],
  },
  {
    id: "traits-macro",
    term: "Macro traits",
    section: "roster",
    short: "Shotcaller, Follower and the jungler's side of the map: who leads the calls and where the jungler plays.",
    long: "Macro traits describe how the team plays the map. A Shotcaller leads and Followers execute; two shotcallers clash. Topside and Botside Junglers decide which carry gets jungle attention, so pair them with a Resource Hog on the same side.",
    seeAlso: ["trait-shotcaller", "trait-follower", "trait-topside-jungler", "trait-botside-jungler"],
  },
  ...(Object.keys(TRAIT_ENTRIES) as PlayerTraitId[]).map(
    (id): GlossaryEntry => ({
      id: traitGlossaryId(id),
      term: TRAIT_TERMS[id],
      section: "roster",
      short: TRAIT_ENTRIES[id].short,
      long: TRAIT_ENTRIES[id].long,
      seeAlso: [TRAIT_FAMILY_OF[id], "traits"],
    }),
  ),
  {
    id: "spirit",
    term: "Spirit",
    section: "roster",
    short: "Your players' morale. Motivated players perform better; Unhappy or On Edge players perform worse and less steadily.",
    long: "Each player on your team has a Spirit level: Motivated, Stable, Frustrated, Unhappy or On Edge. It changes after every series: wins, sweeps, Game MVPs and comfortable picks raise it; losses, off-comfort champions and traits that aren't respected (a starved Resource Hog, for example) lower it. Games are judged against each player's own level: a star who plays below it feels the pressure even in a win, while a role player who plays above it is happy. Big matches count more (playoffs, international tournaments, finals), a long run of easy wins makes players comfortable, and tired players lose Spirit. Now and then a player goes through a slump, and small moments (homesickness, criticism, fan support, milestones) move it too. Over time, Spirit drifts back toward a steady middle, so nobody stays stuck at the top or the bottom for long. Motivated players perform better, low Spirit makes them worse and less consistent, and the team leader's mood spreads to the others. The Spirit Log tab explains every change.",
    seeAlso: ["fatigue", "slump", "talk", "champion-mastery", "traits", "team-fit"],
    where: "Rosters → Spirit Log, draft player cards, series confirmation",
  },
  {
    id: "fatigue",
    term: "Fatigue",
    section: "roster",
    short: "How worn out a player is from playing series after series. High fatigue lowers Spirit and makes a slump more likely.",
    long: "Every series a player plays adds to their fatigue: longer series add more, and international tournaments more still. It drops by half between splits and resets at the start of a new year. Fatigue is Low, Medium or High; a player with High fatigue loses a little Spirit after every series and is more likely to go through a slump.",
    seeAlso: ["spirit", "slump"],
    where: "Rosters → Spirit Log, player cards (High only)",
  },
  {
    id: "slump",
    term: "Slump",
    section: "roster",
    short: "A rough patch: the player's Spirit drops sharply and keeps slipping for a few series. A talk can shorten it.",
    long: "Now and then a player goes through a rough patch, more often when they are tired, under pressure or a star with high expectations, and less often when they are calm by nature. Their Spirit drops sharply at once and slips a little after each series until the slump ends; a strong series (a Game MVP or playing above expectations) shortens it, and so does a talk. At most one player on your team is in a slump at a time, and the same player won't have another one for a year.",
    seeAlso: ["spirit", "fatigue", "talk"],
    where: "Rosters → Spirit Log, player cards, the dialog after the series",
  },
  {
    id: "talk",
    term: "Talk",
    section: "roster",
    short: "Once per split you can talk to each of your players to lift their Spirit or shorten a slump.",
    long: "In the Spirit Log, TALK has a one-on-one with the player. It helps most when their Spirit is low, and with a player in a slump it also shortens the slump. A very volatile player may take it badly. Each player can be talked to once per split, and not during a series.",
    seeAlso: ["spirit", "slump"],
    where: "Rosters → Spirit Log, the slump dialog",
  },
  {
    id: "team-fit",
    term: "Team Fit",
    section: "roster",
    short: "How your five players' traits fit together: resource conflicts, missing setup, strengths to play around.",
    long: "Team Fit reads the traits of the five starters together. It warns about conflicts (too many Resource Hogs, two carries off bot lane, a Needs Setup carry with nobody who engages, two counter-pickers) and notes strengths (a clear resource split, a roster that starts strong or improves during a series). It updates live while you build the roster.",
    seeAlso: ["traits", "traits-resources", "comms"],
    where: "Build Your Roster, Rosters",
  },

  // ─── Draft ────────────────────────────────────────────────────────────────
  {
    id: "draft-detail",
    term: "Draft detail",
    section: "draft",
    short: "Medium shows what each champion offers, needs and counters during the draft; Hard shows only names and roles.",
    long: "Draft detail is chosen at New Game. In Medium the draft shows champion details, composition identity, warnings and team attributes. In Hard you see only champion names and roles, and you judge the picks yourself; the post-game report still shows what worked.",
    seeAlso: ["game-setup", "comp-identity", "team-attributes"],
    where: "New Game, Draft",
  },
  {
    id: "draft-phases",
    term: "Draft phases",
    section: "draft",
    short: "Bans and picks alternate between blue and red side: a first ban phase, a first pick phase, a second ban phase and the last picks.",
    long: "Each game starts with a draft, as in professional play: three bans per team, then three picks each, then two more bans and the last two picks. Blue side picks first; red side gets the last pick. Choose a champion and press LOCK IN on your turn; after the last pick you can swap champions between roles.",
    seeAlso: ["blue-red-side", "fearless", "comp-identity"],
    where: "Draft",
  },
  {
    id: "blue-red-side",
    term: "Blue / red side",
    section: "draft",
    short: "Blue side has the first pick; red side gets the last pick, which is good for counter-picks.",
    long: "Blue side starts the draft and secures the first pick. Red side answers with two picks in a row and has the very last pick of the draft, which makes it easier to counter-pick. The Scouting card on Rosters shows how a team does on each side.",
    seeAlso: ["draft-phases", "counters"],
    where: "Draft, Rosters → Scouting",
  },
  {
    id: "fearless",
    term: "Fearless",
    section: "draft",
    short: "Once a champion is played in a game of the series, neither team can play it again in that series.",
    long: "Every series in the game uses the Fearless format: a champion played in one game is blocked for both teams in the rest of the series. Deep champion pools matter more the longer the series goes, and players with few strong champions run out of comfortable picks.",
    seeAlso: ["best-of", "champion-mastery", "trait-signature-player"],
    where: "Draft (blocked champions), schedule format",
  },
  {
    id: "comp-identity",
    term: "Composition identity",
    section: "draft",
    short: "The plan your five champions add up to: dive, poke, pick, front-to-back, teamfight, protect-the-carry or side-lane.",
    long: "As you pick, the draft reads what your champions offer together and names the composition's identity, with how clear it is. A clear identity plays better than a split one (for example dive and poke mixed). Identities counter each other, so the enemy's identity matters when you pick the last champions.",
    seeAlso: ["identity-teamfight", "identity-dive", "identity-poke", "identity-pick", "identity-front-to-back", "identity-protect-carry", "identity-side-lane", "needs"],
    where: "Draft (under each team)",
  },
  {
    id: "identity-teamfight",
    term: "Teamfight",
    section: "draft",
    short: "Engage, follow-up and frontline: wins big five-versus-five fights.",
    long: "A teamfight composition has engage, follow-up damage and a frontline. It wants to group and take objectives with all five players.",
    seeAlso: ["comp-identity"],
  },
  {
    id: "identity-dive",
    term: "Dive",
    section: "draft",
    short: "Jumps onto the enemy backline with engage and burst.",
    long: "A dive composition uses engage, mobility and burst to reach the enemy carries. It is weak into peel and disengage.",
    seeAlso: ["comp-identity"],
  },
  {
    id: "identity-poke",
    term: "Poke",
    section: "draft",
    short: "Damages from range before the fight starts, then sieges towers.",
    long: "A poke composition wears the enemy down from long range and sieges towers. It needs waveclear and disengage, and struggles when the enemy can dive onto it.",
    seeAlso: ["comp-identity"],
  },
  {
    id: "identity-pick",
    term: "Pick",
    section: "draft",
    short: "Catches single enemies out of position with reliable crowd control and burst.",
    long: "A pick composition looks for isolated enemies with reliable crowd control, burst and roaming, then turns the man advantage into objectives.",
    seeAlso: ["comp-identity"],
  },
  {
    id: "identity-front-to-back",
    term: "Front-to-back",
    section: "draft",
    short: "A frontline protects carries who deal sustained damage from behind.",
    long: "A front-to-back composition puts tanks in front and lets its carries deal sustained damage from behind them. It is weak into dive and burst that skip the frontline.",
    seeAlso: ["comp-identity"],
  },
  {
    id: "identity-protect-carry",
    term: "Protect the carry",
    section: "draft",
    short: "Peel and anti-dive around one hyper carry.",
    long: "A protect-the-carry composition invests in peel, disengage and enchanters so that one carry can deal damage safely. It wants a carry worth protecting.",
    seeAlso: ["comp-identity", "trait-needs-setup"],
  },
  {
    id: "identity-side-lane",
    term: "Side-lane",
    section: "draft",
    short: "A strong split pusher pressures a side lane while the team holds the rest of the map (1-3-1).",
    long: "A side-lane composition sends a strong duelist to push a side lane while the other four hold the map. It works when the enemy has no good answer to the split pusher; the results report shows it as side-lane pressure.",
    seeAlso: ["comp-identity", "why-it-ended"],
  },
  {
    id: "needs",
    term: "Needs",
    section: "draft",
    short: "What your composition is still missing (frontline, engage, damage in a phase…). The draft lists them as warnings.",
    long: "Champions offer things to the team (frontline, peel, engage, poke, damage and more) and some need things from it. The draft compares what your composition has with what it needs and shows what is missing as warnings, such as no frontline or not enough engage. A missing need weakens the composition in the match.",
    seeAlso: ["damage-phases", "comp-identity", "team-attributes"],
    where: "Draft (warnings under your team)",
  },
  {
    id: "team-attributes",
    term: "Team attributes",
    section: "draft",
    short: "Five bars that add up what your champions bring: Fight, Protect, Threat, Damage and Map, plus the damage type.",
    long: "Team Attributes sum what the picked champions offer the team, in five groups. Fight is starting and following up teamfights: engage, crowd control, zone control. Protect is keeping your carries alive: frontline, peel, disengage, sustain. Threat is reaching and catching key targets: dive, backline access, picks. Damage is how hard the team hits: burst, damage over a fight, against tanks and into the late game, with the physical / magic split. Map is pressure away from fights: poke, siege, waveclear, side lanes, roams, objectives and early priority. Hover a bar to see what fills it and which champions bring it; in Details, each pick shows its two main strengths. A composition is usually strong in a few groups, not all of them.",
    seeAlso: ["needs", "comp-identity"],
    where: "Draft (bottom of each team)",
  },
  {
    id: "damage-phases",
    term: "Damage by phase",
    section: "draft",
    short: "How much damage your composition has early, in mid game and late. Too little in a phase shows a Low damage warning.",
    long: "Each champion deals more damage in some phases of the game than others. From the fourth pick, the draft adds up your team's damage for early, mid and late game and warns when a phase is too low. Without damage a team can't force fights, take towers quickly or close the game, and the results report says so when it decided the match.",
    seeAlso: ["needs", "why-it-ended"],
    where: "Draft warnings, results report",
  },
  {
    id: "counters",
    term: "Counters",
    section: "draft",
    short: "Lane counters beat the champion in the same role; team counters (\"Counter in teamfights\") hurt the enemy composition as a whole.",
    long: "A lane counter is strong against the champion it faces in the same role (bot lane counts as two versus two). A team counter works against the enemy composition rather than one lane. Hovering a champion in the draft shows both, only for the role it will play.",
    seeAlso: ["blue-red-side", "trait-counter-specialist", "trait-lane-dominator"],
    where: "Draft (champion hover)",
  },
  {
    id: "player-score",
    term: "Game score",
    section: "draft",
    short: "Each player's rating for one game, from 0 to 10, based on their performance and KDA.",
    long: "After every game each player gets a score out of 10 that combines how well they played with their KDA, adjusted for their role. Scores above 9 are rare. The averages feed the Award Race, Spirit and season awards.",
    seeAlso: ["game-mvp", "award-race"],
    where: "Match results, Rosters → Stats",
  },
  {
    id: "game-mvp",
    term: "Game MVP",
    section: "draft",
    short: "The highest-scoring player on the winning team of a game.",
    long: "Each game names one MVP: the player with the highest score on the winning team. Game MVPs raise Spirit and count towards the Award Race, Most Player of the Match and Season MVP.",
    seeAlso: ["player-score", "most-potm"],
    where: "Match results, Rosters, Award Race",
  },
  {
    id: "why-it-ended",
    term: "Why it ended",
    section: "draft",
    short: "The results tab that shows which factors decided the game: draft, players, side-lane pressure, damage and more.",
    long: "Why it ended lists what made the winner win and how much each factor moved the result, plus what worked for you. It flags upsets and close games. The draft report next to it grades the draft on four pillars: Composition, Lanes, Players and Preparation.",
    seeAlso: ["draft-pillars", "damage-phases"],
    where: "Match results",
  },
  {
    id: "draft-pillars",
    term: "Draft pillars",
    section: "draft",
    short: "The draft report grades your draft on Composition, Lanes, Players and Preparation.",
    long: "Composition grades the identity and needs; Lanes grades the matchups; Players grades how well the picks suit your players' mastery and traits; Preparation grades bans and reading the opponent. Each pillar explains its grade, so you can see what to draft differently.",
    seeAlso: ["why-it-ended", "comp-identity", "champion-mastery"],
    where: "Match results → Draft",
  },

  // ─── Season ───────────────────────────────────────────────────────────────
  {
    id: "league-format",
    term: "League format",
    section: "season",
    short: "A single round robin of Bo3 series, then the top teams play a double-elimination playoff.",
    long: "Each split starts with a regular season: every team plays every other team once, in Best of 3 series (with an odd number of teams, each team has one bye round). The top of the standings qualifies for a double-elimination playoff of Best of 5 series. A year has three splits (Winter, Spring, Summer), each followed by an international tournament.",
    seeAlso: ["double-elimination", "best-of", "internationals"],
    where: "Dashboard → Format details",
  },
  {
    id: "bye",
    term: "Bye",
    section: "season",
    short: "A round in which a team doesn't play. With an odd number of teams, each team has one bye in the regular season.",
    long: "A league with a created team has an odd number of teams, so one team sits out each round of the regular season. Every team gets exactly one bye and still plays every other team once; your bye is shown in the schedule as Bye this round. During the regular season, teams can have a different number of series played.",
    seeAlso: ["league-format", "created-team"],
    where: "Dashboard schedule",
  },
  {
    id: "double-elimination",
    term: "Double elimination",
    section: "season",
    short: "A playoff where a team is out only after two losses: the upper bracket loser drops to the lower bracket.",
    long: "In a double-elimination playoff, teams in the upper bracket get a second life: losing sends them to the lower bracket instead of home. A loss in the lower bracket eliminates the team. The best regular-season seeds start in the upper bracket. The upper and lower bracket winners meet in the Grand Final.",
    seeAlso: ["league-format"],
    where: "Dashboard playoffs, Road to",
  },
  {
    id: "best-of",
    term: "Bo1 / Bo3 / Bo5",
    section: "season",
    short: "Best of 1, 3 or 5: the series ends when a team wins 1, 2 or 3 games.",
    long: "A Best of 3 is won by the first team to win two games, a Best of 5 by the first to three. Longer series reward deep champion pools (Fearless blocks played champions) and players who adapt. The Worlds Swiss Stage also uses Best of 1.",
    seeAlso: ["fearless", "trait-series-adapter", "trait-fast-starter"],
  },
  {
    id: "play-simulate",
    term: "Play and Simulate",
    section: "season",
    short: "PLAY opens the draft for your series; SIMULATE resolves a series instantly.",
    long: "Your own series are played with PLAY: you draft every game and the match is simulated from that draft. Other series are resolved with SIMULATE, one at a time or in a batch (the rest of the round, or everything up to your next match). Other leagues play in the background and are shown only up to your progress.",
    seeAlso: ["road-to"],
    where: "Dashboard schedule",
  },
  {
    id: "road-to",
    term: "Road to",
    section: "season",
    short: "The page that shows the race to the next international tournament: playoff chances and qualification slots in every league.",
    long: "Road to shows every league's standings with each team's status, and the slots for the next international tournament if the playoffs ended today. Statuses are only shown when they are certain: Playoffs clinched, Eliminated, Qualified, Out, or what the next match decides.",
    seeAlso: ["qualification-status", "internationals"],
    where: "Sidebar → Road to",
  },
  {
    id: "qualification-status",
    term: "Qualification statuses",
    section: "season",
    short: "Playoffs clinched / Eliminated / Qualified / Out are certain whatever happens next; \"with a win / with a loss\" depends on the next match.",
    long: "Playoffs clinched means the team makes the playoffs whatever the remaining results; Eliminated means it can no longer make them. In the playoffs, Qualified and Out refer to the international tournament. \"Qualifies with a win\" and \"Eliminated with a loss\" say what the team's next match decides; In the race means nothing is settled yet.",
    seeAlso: ["road-to"],
    where: "Road to",
  },
  {
    id: "award-race",
    term: "Award Race",
    section: "season",
    short: "The live ranking for the season awards: team win rate, average score, Game MVPs and KDA in the regular season.",
    long: "The Award Race ranks players by an award score made of their team's win rate, their average game score, their Game MVPs and their KDA, using regular-season games of the current split. Players need a minimum number of games to enter. The standings at the end of the regular season decide Season MVP and the All-Pro teams.",
    seeAlso: ["season-mvp", "all-pro", "player-score", "game-mvp"],
    where: "Sidebar → Award Race",
  },
  {
    id: "season-mvp",
    term: "Season MVP",
    section: "season",
    short: "The top player of the Award Race at the end of the regular season.",
    long: "At the end of each regular season, the player at the top of the Award Race becomes the league's Regular Season MVP. The award appears in the player's AWARDS tab, marked in-game.",
    seeAlso: ["award-race", "all-pro"],
    where: "End of regular season, Rosters → Awards",
  },
  {
    id: "all-pro",
    term: "All-Pro teams",
    section: "season",
    short: "The best three players in each role at the end of the regular season: 1st, 2nd and 3rd All-Pro Team.",
    long: "For every role, the three best players in the Award Race make the 1st, 2nd and 3rd All-Pro Team of the split.",
    seeAlso: ["award-race", "season-mvp"],
    where: "End of regular season, Rosters → Awards",
  },
  {
    id: "most-potm",
    term: "Most Player of the Match",
    section: "season",
    short: "The player with the most Game MVPs in the regular season.",
    long: "Most Player of the Match goes to the player with the most Game MVPs in the regular season; ties are broken by the award score.",
    seeAlso: ["game-mvp", "award-race"],
    where: "End of regular season, Rosters → Awards",
  },
  {
    id: "finals-mvp",
    term: "Finals MVP",
    section: "season",
    short: "The best player of the final, chosen from the winning team.",
    long: "After a league Grand Final or the final of an international tournament, the best player of the champion team in that series becomes Finals MVP. Every player of the champion team also receives the title.",
    seeAlso: ["season-mvp"],
    where: "After the final, Rosters → Awards",
  },
  {
    id: "rookie-of-the-year",
    term: "Rookie of the Year",
    section: "season",
    short: "The best player in their first professional year, judged on all three regular seasons of the year.",
    long: "At the end of each year, every league names a Rookie of the Year among players in their debut year, ranked by the award score over all three regular seasons.",
    seeAlso: ["award-race"],
    where: "End of the year, Rosters → Awards",
  },

  // ─── Tournaments ──────────────────────────────────────────────────────────
  {
    id: "internationals",
    term: "International tournaments",
    section: "tournaments",
    short: "After every split, the best teams of LCK, LPL, LEC and LCS meet: First Stand, MSI, then Worlds.",
    long: "Each split ends with an international tournament: First Stand after Winter, MSI after Spring and Worlds after Summer. Teams qualify through their league's playoff placings; Road to shows the slots and who would qualify. Results there decide some later slots too: First Stand ranks the regions for MSI seeding, and MSI gives Worlds spots to its champion and the best other region.",
    seeAlso: ["first-stand", "msi", "worlds", "road-to"],
    where: "After each split, Road to",
  },
  {
    id: "first-stand",
    term: "First Stand",
    section: "tournaments",
    short: "The first international of the year: the top teams of each league, two GSL groups, then a Bo5 knockout.",
    long: "First Stand follows the Winter split. The qualified teams play two GSL groups (two wins to go through, two losses to go home), then a single-elimination knockout. Every series is Best of 5 and Fearless. Its region ranking decides seeding at MSI.",
    seeAlso: ["gsl", "internationals", "msi"],
  },
  {
    id: "msi",
    term: "MSI",
    section: "tournaments",
    short: "The Mid-Season Invitational: a GSL Play-In, then a double-elimination bracket of 8. The winner qualifies for Worlds.",
    long: "MSI follows the Spring split. League champions and the best second seeds go straight to the Bracket Stage; the others play a GSL Play-In for the last places. The Bracket Stage is a double-elimination bracket of 8, every series Best of 5 and Fearless. The MSI champion qualifies for Worlds, and the best other region earns an extra Worlds slot.",
    seeAlso: ["gsl", "double-elimination", "worlds"],
  },
  {
    id: "worlds",
    term: "Worlds",
    section: "tournaments",
    short: "The World Championship: a Swiss Stage, then a Bo5 single-elimination knockout of 8 teams.",
    long: "Worlds follows the Summer split. The Swiss Stage pairs teams with the same record each round: three wins advance, three losses go home. Series are Best of 1, or Best of 3 when a team can advance or be eliminated. The 8 survivors play a single-elimination knockout of Best of 5 series. Everything is Fearless.",
    seeAlso: ["swiss", "internationals", "best-of"],
  },
  {
    id: "gsl",
    term: "GSL group",
    section: "tournaments",
    short: "A group of four where two wins send a team through and two losses send it home.",
    long: "In a GSL group, the four teams play two opening matches. The winners meet in the Winners' Match (its winner finishes first), the losers in an Elimination Match. The Winners' Match loser and the Elimination Match winner play a Decider for the second place.",
    seeAlso: ["first-stand", "msi"],
  },
  {
    id: "swiss",
    term: "Swiss Stage",
    section: "tournaments",
    short: "Each round pairs teams with the same record; three wins advance, three losses eliminate.",
    long: "In the Swiss Stage nobody is eliminated after one loss: each round, teams with the same win–loss record play each other. Three wins send a team to the knockout, three losses send it home. Matches that can decide a team's fate are Best of 3.",
    seeAlso: ["worlds"],
  },
];

export const GLOSSARY: readonly GlossaryEntry[] = ENTRIES;

const BY_ID = new Map(ENTRIES.map((entry) => [entry.id, entry]));

export function getGlossaryEntry(id: string): GlossaryEntry | undefined {
  return BY_ID.get(id);
}

/** Textul scurt al unui trait (chip, card de jucător). */
export const traitShort = (id: PlayerTraitId) => TRAIT_ENTRIES[id].short;

/** Linkul spre termen în pagina Help. */
export const helpHref = (id: string) => `/gameplay-dashboard/help#${id}`;
