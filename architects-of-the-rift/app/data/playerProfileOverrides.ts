import type { PlayerAdaptationProfile, PlayerArchetypeAffinity, PlayerPhaseProfile } from "@/app/types/player";
import type { PlayerTraitId } from "@/app/types/playerTraits";

// PLAYTEST_1_FIXES §8: etichetele de stil (primaryStyle / secondaryStyle / primaryDisplayOverride) s-au scos; în UI
// se afișează trait-urile.
// tagOverrides         → control manual asupra tagurilor după auto-derivare
//                          add:    injectezi taguri specifice jucătorului
//                          remove: elimini taguri corect calculate dar înșelătoare
//                          (PLAYER_TRAITS: tag-urile nu se mai afișează; au rămas doar ca date istorice)
// traits               → PLAYER_TRAITS: trait-uri manuale (au prioritate față de cele derivate din stats)
// noDerivedTraits      → trait-urile care nu se derivă pentru jucător (când derivarea e greșită pentru el)
type PlayerProfileOverride = {
  phaseProfile?: PlayerPhaseProfile;
  archetypeAffinity?: Partial<PlayerArchetypeAffinity>;
  adaptationProfile?: Partial<PlayerAdaptationProfile>;
  tagOverrides?: {
    add?: string[];
    remove?: string[];
  };
  traits?: { id: PlayerTraitId; intensity?: 1 | 2 }[];
  noDerivedTraits?: PlayerTraitId[];
};

export const playerProfileOverrides: Record<string, PlayerProfileOverride> = {
  // ══════════════════════════════════════════════════════════════════
  // LCK — BFX
  // ══════════════════════════════════════════════════════════════════
  "clear": {
    tagOverrides: { add: ["Scaling", "Stable", "Systematic"] },
  },
  "raptor": {
    tagOverrides: { add: ["Early Game", "Dive", "Pathing"] },
  },
  "vicla": {
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Dive"] },
  },
  "diable": {
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Teamfight"] },
  },
  "kellin": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — DNS
  // ══════════════════════════════════════════════════════════════════
  "dudu": {
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight"] },
  },
  "pyosik": {
    tagOverrides: { add: ["Early Game", "Snowball"] },
  },
  "clozer": {
    tagOverrides: { add: ["Lane Dominant", "Scaling"] },
  },
  "deokdam": {
    traits: [{ id: "weakside_ready" }],
    noDerivedTraits: ["resource_hog"],
    tagOverrides: { add: ["Stable", "Scaling", "Teamfight"] },
  },
  "peter": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — DRX
  // ══════════════════════════════════════════════════════════════════
  "rich": {
    traits: [{ id: "weakside_ready" }],
    noDerivedTraits: ["resource_hog"],
    tagOverrides: { add: ["Stable", "Scaling", "Flexible"] },
  },
  "willer": {
    tagOverrides: { add: ["Objective", "Systematic", "Pathing"] },
  },
  "ucal": {
    tagOverrides: { add: ["Flexible", "Scaling"] },
  },
  "jiwoo": {
    tagOverrides: { add: ["Scaling", "Late Game", "Teamfight"] },
  },
  "andil": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — DPlus KIA
  // ══════════════════════════════════════════════════════════════════
  "siwoo": {
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight"] },
  },
  "lucid": {
    tagOverrides: { add: ["Early Game", "Dive", "Tempo"] },
  },
  "showmaker": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Flexible", "Late Game"] },
  },
  "smash": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Stable"] },
  },
  "career": {
    tagOverrides: { add: ["Vision", "Systematic", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — Gen.G  ★ SUPERSTARS
  // ══════════════════════════════════════════════════════════════════
  "kiin": {
    traits: [{ id: "weakside_ready", intensity: 2 }],
    noDerivedTraits: ["resource_hog"],
    // Kiin is a brawler duelist — 7 solo kills at First Stand, consistently aggressive
    tagOverrides: { add: ["Early Game", "Dive", "Snowball", "Lane Dominant"] },
  },
  "canyon": {
    // Canyon: intelligent, systematic, objective-focused jungler — not a chaos player
    phaseProfile: {
      early: { laneControl: 6.2, skirmish: 9.5, stability: 8.2, mapPlay: 9.4, teamfight: 8.1, clutch: 8.3 },
      mid: { laneControl: 6.0, skirmish: 9.3, stability: 8.5, mapPlay: 9.5, teamfight: 8.5, clutch: 8.5 },
      late: { laneControl: 5.8, skirmish: 8.4, stability: 8.7, mapPlay: 9.1, teamfight: 8.8, clutch: 8.4 },
    },
    archetypeAffinity: { engage: 9.0, carry: 8.8, tank: 8.5, dive: 9.3, setup: 9.1 },
    adaptationProfile: { draftFlex: 8.8, creativity: 8.3, composure: 8.8, matchupLearning: 9.1 },
    tagOverrides: { add: ["Objective", "Systematic", "Pathing", "Stable"] },
  },
  "chovy": {
    traits: [{ id: "resource_hog", intensity: 2 }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Chovy: best laner in the world, dominant carry, late-game monster
    phaseProfile: {
      early: { laneControl: 9.5, skirmish: 8.1, stability: 9.4, mapPlay: 8.3, teamfight: 8.5, clutch: 8.4 },
      mid: { laneControl: 9.4, skirmish: 8.5, stability: 9.2, mapPlay: 8.6, teamfight: 8.9, clutch: 8.6 },
      late: { laneControl: 9.1, skirmish: 8.6, stability: 9.3, mapPlay: 8.8, teamfight: 9.3, clutch: 8.9 },
    },
    archetypeAffinity: { carry: 9.8, poke: 9.2, frontToBack: 9.0, setup: 8.4 },
    adaptationProfile: { draftFlex: 8.8, creativity: 8.2, composure: 9.1, matchupLearning: 9.0 },
    tagOverrides: { add: ["Lane Dominant", "Systematic", "Late Game", "Scaling"] },
  },
  "ruler": {
    traits: [{ id: "resource_hog", intensity: 2 }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Ruler: premier scaling ADC, consistent and methodical
    tagOverrides: { add: ["Late Game", "Systematic", "Stable", "Teamfight"] },
  },
  "duro": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — Brion (bottom tier)
  // ══════════════════════════════════════════════════════════════════
  "casting": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "gideon": {
    tagOverrides: { add: ["Objective", "Pathing"] },
  },
  "roamer": {
    tagOverrides: { add: ["Flexible", "Scaling"] },
  },
  "teddy": {
    tagOverrides: { add: ["Stable", "Teamfight", "Scaling"] },
  },
  "namgung": {
    tagOverrides: { add: ["Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — HLE
  // ══════════════════════════════════════════════════════════════════
  "zeus": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Zeus: aggressive carry top who can also teamfight well
    tagOverrides: { add: ["Lane Dominant", "Snowball", "Teamfight", "Early Game"] },
  },
  "kanavi": {
    // Kanavi: early-aggression jungler, dive-heavy, known for invades
    archetypeAffinity: { engage: 9.2, dive: 9.4, carry: 8.7, setup: 8.6 },
    adaptationProfile: { draftFlex: 8.7, creativity: 8.5, composure: 8.3, matchupLearning: 9.1 },
    tagOverrides: { add: ["Early Game", "Dive", "Invader", "Tempo"] },
  },
  "zeka": {
    // Zeka: #1 POTM in LCK Spring. High-lane-control carry mid
    tagOverrides: { add: ["Lane Dominant", "Early Game", "Snowball", "Teamfight"] },
  },
  "gumayusi": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Stable", "Teamfight", "Scaling"] },
  },
  "delight": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — KT Rolster  ★ SUPERSTAR: Bdd
  // ══════════════════════════════════════════════════════════════════
  "perfect": {
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight"] },
  },
  "cuzz": {
    tagOverrides: { add: ["Objective", "Systematic", "Pathing"] },
  },
  "bdd": {
    // Bdd: 9RP mid, extremely systematic and stable. Controller identity with carry threat.
    // POTM top3 in LCK Spring. Best player on 7-0 KT.
    tagOverrides: { add: ["Systematic", "Late Game", "Stable", "Flexible"] },
  },
  "aiming": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Lane Dominant", "Stable", "Teamfight"] },
  },
  "effort": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — Nongshim RedForce
  // ══════════════════════════════════════════════════════════════════
  "kingen": {
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight"] },
  },
  "sponge": {
    tagOverrides: { add: ["Early Game", "Invader", "Tempo"] },
  },
  "scout": {
    // Scout: 8RP mid, strong carry and playmaking mid laner
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Teamfight", "Flexible"] },
  },
  "taeyoon": {
    tagOverrides: { add: ["Stable", "Scaling", "Teamfight"] },
  },
  "lehends": {
    // PLAYTEST_1_FIXES §4.4: cunoscut pentru roam și Bard; nu iese din derivare.
    traits: [{ id: "roaming_support" }],
    tagOverrides: { add: ["Vision", "High Risk"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCK — T1  ★ SUPERSTARS: Faker, Keria
  // ══════════════════════════════════════════════════════════════════
  "doran": {
    traits: [{ id: "weakside_ready" }],
    noDerivedTraits: ["resource_hog"],
    tagOverrides: { add: ["Teamfight", "Stable", "Lane Dominant"] },
  },
  "oner": {
    phaseProfile: {
      early: { laneControl: 5.8, skirmish: 9.0, stability: 8.0, mapPlay: 8.7, teamfight: 8.2, clutch: 8.1 },
      mid: { laneControl: 5.8, skirmish: 8.9, stability: 8.2, mapPlay: 8.9, teamfight: 8.6, clutch: 8.5 },
      late: { laneControl: 5.5, skirmish: 8.1, stability: 8.4, mapPlay: 8.8, teamfight: 8.9, clutch: 8.8 },
    },
    archetypeAffinity: { engage: 9.1, dive: 9.0, setup: 8.8, tank: 8.0 },
    adaptationProfile: { draftFlex: 8.5, creativity: 8.2, composure: 8.7, matchupLearning: 8.6 },
    tagOverrides: { add: ["Early Game", "Snowball", "Invader", "Dive"] },
  },
  "faker": {
    traits: [{ id: "enabler" }],
    noDerivedTraits: ["resource_hog"],
    // Faker in 2026: cerebral macro god. Not a laner anymore — plays for
    // team structure, IQ wins, and knowledge edge. Controller identity.
    phaseProfile: {
      early: { laneControl: 7.8, skirmish: 7.9, stability: 9.1, mapPlay: 8.8, teamfight: 8.4, clutch: 9.2 },
      mid: { laneControl: 8.0, skirmish: 8.3, stability: 9.0, mapPlay: 9.4, teamfight: 8.9, clutch: 9.4 },
      late: { laneControl: 8.2, skirmish: 8.4, stability: 9.3, mapPlay: 9.3, teamfight: 9.5, clutch: 9.7 },
    },
    archetypeAffinity: { setup: 9.7, utility: 9.4, carry: 8.9, poke: 8.7, frontToBack: 9.2 },
    adaptationProfile: { draftFlex: 9.5, creativity: 9.0, composure: 9.8, matchupLearning: 9.7 },
    tagOverrides: { add: ["Systematic", "Late Game", "Flexible", "Vision"] },
  },
  "peyz": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Lane Dominant", "Early Game", "Snowball", "Teamfight"] },
  },
  "keria": {
    // Keria: most creative support in the world. Unorthodox picks, high-variance
    // plays, roaming impact. NOT a passive utility support.
    // PLAYTEST_1_FIXES §4.4: exemplul clasic de support care roamează (Bard, Rakan).
    traits: [{ id: "roaming_support", intensity: 2 }],
    phaseProfile: {
      early: { laneControl: 9.2, skirmish: 8.8, stability: 8.4, mapPlay: 9.0, teamfight: 8.5, clutch: 8.2 },
      mid: { laneControl: 8.7, skirmish: 8.6, stability: 8.4, mapPlay: 9.5, teamfight: 8.9, clutch: 8.6 },
      late: { laneControl: 8.2, skirmish: 8.2, stability: 8.8, mapPlay: 9.2, teamfight: 9.1, clutch: 8.9 },
    },
    archetypeAffinity: { enchanter: 9.5, engage: 9.3, utility: 9.8, setup: 9.6, poke: 8.8 },
    adaptationProfile: { draftFlex: 9.8, creativity: 9.7, composure: 8.9, matchupLearning: 9.4 },
    tagOverrides: { add: ["Creative", "High Risk", "Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // Free Agents
  // ══════════════════════════════════════════════════════════════════
  "theshy": {
    traits: [{ id: "resource_hog", intensity: 2 }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Lane Dominant", "High Risk", "Volatile"] },
  },
  "baus": {
    tagOverrides: { add: ["Volatile", "Selfless", "Coinflip"] }
  },
  "peanut": {
    tagOverrides: { add: ["Early Game", "Snowball"] },
  },
  "clid": {
    tagOverrides: { add: ["Objective", "Stable"] },
  },
  "doinb": {
    tagOverrides: { add: ["Creative", "Flexible"] },
  },
  "rookie": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: {
      add: ["Scaling", "Control", "Teamfight"]
    },
  },
  "perkz": {
    tagOverrides: {
      add: ["Flexible", "Clutch", "High Variance"]
    },
  },
  "crownie": {
    tagOverrides: {
      add: ["Scaling", "Teamfight", "Stable"]
    },
  },
  "deft": {
    tagOverrides: { add: ["Stable", "Scaling", "Teamfight"] },
  },
  "beryl": {
    // PLAYTEST_1_FIXES §4.4: cunoscut pentru roam și Bard; nu iese din derivare.
    traits: [{ id: "roaming_support" }],
    tagOverrides: { add: ["Vision", "Flexible"] },
  },
  "rekkles": {
    tagOverrides: {
      add: ["Stable", "Vision", "Teamfight"]
    },
  },
  "ghost": {
    tagOverrides: { add: ["Stable", "Systematic"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — Fnatic (weak Spring 2026, 1-3)
  // ══════════════════════════════════════════════════════════════════
  "empyros": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "razork": {
    tagOverrides: { add: ["Early Game", "Snowball", "Dive"] },
  },
  "vladi": {
    tagOverrides: { add: ["Scaling", "Lane Dominant", "Flexible"] },
  },
  "upset": {
    traits: [{ id: "resource_hog", intensity: 2 }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Stable", "Scaling", "Teamfight"] },
  },
  "lospa": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — G2 Esports  ★ LEC BEST PER ROLE: BB, SkewMond, Caps, Hans, Labrov
  // ══════════════════════════════════════════════════════════════════
  "brokenblade": {
    traits: [{ id: "weakside_ready" }],
    noDerivedTraits: ["resource_hog"],
    tagOverrides: { add: ["Early Game", "Snowball", "Teamfight", "High Risk"] },
  },
  "skewmond": {
    // SkewMond: dominant playmaker, swept two LCK teams at First Stand.
    // Smart pathing, tempo-based, early objective focus.
    tagOverrides: { add: ["Tempo", "Early Game", "Pathing", "Objective"] },
  },
  "caps": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Caps: high-variance aggressive mid. Known for solo kills, risky plays,
    // occasional feeding but enormous ceiling. NOT systematic.
    tagOverrides: { add: ["Creative", "High Risk", "Snowball", "Volatile"] },
  },
  "hans-sama": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Hans Sama at First Stand: NOT weakside. High vision score (1.58 VSPM),
    // aggressive early, carry-focused. Second ADC by GPM.
    tagOverrides: { add: ["Lane Dominant", "Vision", "Early Game", "Teamfight"] },
  },
  "labrov": {
    // Labrov: protect-the-carry style. Peel-heavy, systematic, stable.
    // Best LEC support by First Stand performance.
    tagOverrides: { add: ["Peel", "Vision", "Systematic", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — GIANTX (4-2 Spring)
  // ══════════════════════════════════════════════════════════════════
  "lot": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "isma": {
    tagOverrides: { add: ["Early Game", "Dive", "Tempo"] },
  },
  "jackies": {
    // Jackies: best GX player, 4x Player of Series. Lane control mid.
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Scaling"] },
  },
  "noah": {
    tagOverrides: { add: ["Stable", "Scaling", "Teamfight"] },
  },
  "jun": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — Karmine Corp  ★ Best team: G2/KC can contest GenG/BLG
  // ══════════════════════════════════════════════════════════════════
  "canna": {
    // Canna: 3-0 at First Stand for KC. Stable teamfight top, carry threat.
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Stable", "Snowball"] },
  },
  "yike": {
    tagOverrides: { add: ["Early Game", "Snowball", "Dive"] },
  },
  "kyeahoo": {
    tagOverrides: { add: ["Scaling", "Flexible"] },
  },
  "caliste": {
    // Caliste: best LEC ADC. Aggressive, NOT weakside. Very strong laner.
    tagOverrides: { add: ["Lane Dominant", "Early Game", "Snowball", "Teamfight"] },
  },
  "busio": {
    // Busio: best LEC support alongside Labrov. Systematic, high vision.
    tagOverrides: { add: ["Vision", "Systematic", "Teamfight", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — Movistar KOI (3-2 Spring)
  // ══════════════════════════════════════════════════════════════════
  "myrwn": {
    tagOverrides: { add: ["Early Game", "Dive", "Lane Dominant"] },
  },
  "elyoya": {
    tagOverrides: { add: ["Early Game", "Dive", "Snowball"] },
  },
  "jojopyun": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Lane Dominant", "Scaling"] },
  },
  "supa": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Stable", "Teamfight", "Scaling"] },
  },
  "alvaro": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — Natus Vincere (4-1 Spring)
  // ══════════════════════════════════════════════════════════════════
  "maynter": {
    tagOverrides: { add: ["Stable", "Teamfight", "Lane Dominant"] },
  },
  "rhilech": {
    // Rhilech: 4x Player of Series at NAVI. Very impactful early jungler.
    tagOverrides: { add: ["Early Game", "Snowball", "Invader", "Dive"] },
  },
  "poby": {
    tagOverrides: { add: ["Scaling", "Flexible"] },
  },
  "samd": {
    tagOverrides: { add: ["Stable", "Teamfight", "Scaling"] },
  },
  "parus": {
    tagOverrides: { add: ["Vision", "Stable", "Systematic"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — Shifters (0-4 Spring)
  // ══════════════════════════════════════════════════════════════════
  "rooster": {
    tagOverrides: { add: ["Stable"] },
  },
  "boukada": {
    tagOverrides: { add: ["Objective", "Pathing"] },
  },
  "nuc": {
    tagOverrides: { add: ["Scaling", "Lane Dominant"] },
  },
  "paduck": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "trymbi": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — SK Gaming (2-6 Spring)
  // ══════════════════════════════════════════════════════════════════
  "wunder": {
    tagOverrides: { add: ["Stable", "Flexible"] },
  },
  "skeanz": {
    tagOverrides: { add: ["Pathing", "Objective"] },
  },
  "lider": {
    tagOverrides: { add: ["Flexible", "Scaling"] },
  },
  "jopa": {
    // Jopa: 2x POTM at SK despite poor team record. Solid ADC.
    tagOverrides: { add: ["Stable", "Teamfight", "Snowball"] },
  },
  "mikyx": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — Team Heretics (1-6 Spring)
  // ══════════════════════════════════════════════════════════════════
  "tracyn": {
    tagOverrides: { add: ["Stable"] },
  },
  "sheo": {
    tagOverrides: { add: ["Objective", "Pathing"] },
  },
  "serin": {
    tagOverrides: { add: ["Scaling", "Flexible"] },
  },
  "ice": {
    tagOverrides: { add: ["Scaling", "Teamfight"] },
  },
  "way": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LEC — Team Vitality  ★ Best LEC: 6-1 Spring
  // ══════════════════════════════════════════════════════════════════
  "naak-nako": {
    // Naak-Nako: aggressive carry top on best LEC team. Strong laning.
    tagOverrides: { add: ["Early Game", "Dive", "Snowball", "Lane Dominant"] },
  },
  "lyncas": {
    tagOverrides: { add: ["Early Game", "Dive", "Tempo"] },
  },
  "humanoid": {
    // Humanoid: best VIT player, scaling mid laner. NOT a poke player.
    // Strong late game, systematic, Carzzy synergy.
    tagOverrides: { add: ["Scaling", "Late Game", "Systematic", "Teamfight"] },
  },
  "carzzy": {
    // Carzzy: 2x POTM at VIT. Aggressive but consistent carry ADC.
    tagOverrides: { add: ["Teamfight", "Stable", "Snowball"] },
  },
  "fleshy": {
    tagOverrides: { add: ["Vision", "Flexible", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — Anyone's Legend (Tarzan's team)
  // ══════════════════════════════════════════════════════════════════
  "flandre": {
    traits: [{ id: "weakside_ready", intensity: 2 }],
    noDerivedTraits: ["resource_hog"],
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight"] },
  },
  "tarzan": {
    // Tarzan: 9RP jungler. High IQ, objective-focused, systematic play.
    // Rotation timing 94, Objective control 92 from player profile.
    tagOverrides: { add: ["Objective", "Pathing", "Systematic", "Tempo"] },
  },
  "shanks": {
    // Shanks: strong carry mid on AL. Best LPL non-superstar mid.
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Teamfight", "Late Game"] },
  },
  "hope": {
    // Hope at First Stand: aggressive ADC, high damage, NOT weakside.
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Snowball"] },
  },
  "kael": {
    tagOverrides: { add: ["Vision", "Teamfight"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — BLG  ★ SUPERSTARS: Bin, Knight, Viper + strong: ON, XUN
  // ══════════════════════════════════════════════════════════════════
  "bin": {
    traits: [{ id: "resource_hog", intensity: 2 }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Bin: THE brawler. Most aggressive top in the world. 80% WR at First Stand,
    // 4 solo kills, dominates every laning phase physically.
    phaseProfile: {
      early: { laneControl: 9.3, skirmish: 9.0, stability: 7.6, mapPlay: 7.5, teamfight: 8.4, clutch: 8.0 },
      mid: { laneControl: 9.0, skirmish: 9.1, stability: 7.6, mapPlay: 7.8, teamfight: 8.7, clutch: 8.2 },
      late: { laneControl: 8.6, skirmish: 8.6, stability: 7.8, mapPlay: 7.9, teamfight: 8.9, clutch: 8.4 },
    },
    archetypeAffinity: { carry: 9.6, dive: 9.1, engage: 8.0, poke: 7.5 },
    adaptationProfile: { draftFlex: 8.4, creativity: 8.8, composure: 7.8, matchupLearning: 8.7 },
    tagOverrides: { add: ["Early Game", "Dive", "Snowball", "Lane Dominant"] },
  },
  "xun": {
    // XUN: best early-game jungler at First Stand. 46.7% FB%. Invade specialist.
    tagOverrides: { add: ["Early Game", "Invader", "Snowball", "Tempo"] },
  },
  "knight": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Knight: best mid in LPL. Dominant laner (8 solo kills at FS), carry threat.
    // 80% WR, 5.3 KDA. NOT a poke player — mechanical carry with roaming.
    phaseProfile: {
      early: { laneControl: 9.4, skirmish: 8.6, stability: 9.2, mapPlay: 8.8, teamfight: 8.7, clutch: 8.8 },
      mid: { laneControl: 9.3, skirmish: 8.8, stability: 9.1, mapPlay: 9.0, teamfight: 9.0, clutch: 9.0 },
      late: { laneControl: 9.1, skirmish: 8.7, stability: 9.3, mapPlay: 9.1, teamfight: 9.4, clutch: 9.2 },
    },
    archetypeAffinity: { carry: 9.8, poke: 9.2, frontToBack: 8.8, setup: 8.4 },
    adaptationProfile: { draftFlex: 9.1, creativity: 8.7, composure: 9.0, matchupLearning: 9.2 },
    tagOverrides: { add: ["Lane Dominant", "Early Game", "Snowball", "Creative"] },
  },
  "viper": {
    traits: [{ id: "resource_hog", intensity: 2 }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Viper: 9RP ADC. Best ADC at First Stand — highest damage%, highest GPM.
    // Aggressive, NOT weakside. Very dominant in lane.
    tagOverrides: { add: ["Lane Dominant", "Snowball", "Teamfight", "Scaling"] },
  },
  "on": {
    // ON: 9RP support. Best support by KP% at First Stand (73.5%), most assists.
    // Engage-heavy, systematic, vision-oriented.
    tagOverrides: { add: ["Vision", "Systematic", "Dive", "Teamfight"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — EDward Gaming
  // ══════════════════════════════════════════════════════════════════
  "zdz": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "xiaohao": {
    tagOverrides: { add: ["Objective", "Pathing", "Tempo"] },
  },
  "angel": {
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Flexible"] },
  },
  "leave": {
    tagOverrides: { add: ["Stable", "Scaling", "Teamfight"] },
  },
  "parukia": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — Invictus Gaming
  // ══════════════════════════════════════════════════════════════════
  "breathe": {
    traits: [{ id: "weakside_ready" }],
    noDerivedTraits: ["resource_hog"],
    tagOverrides: { add: ["Stable", "Teamfight", "Systematic"] },
  },
  "wei": {
    // Wei: 3x POTM at iG Spring. Active jungler with good game reads.
    tagOverrides: { add: ["Objective", "Early Game"] },
  },
  "renard": {
    tagOverrides: { add: ["Scaling", "Flexible"] },
  },
  "jiaqi": {
    tagOverrides: { add: ["Stable", "Scaling", "Teamfight"] },
  },
  "meiko": {
    tagOverrides: { add: ["Vision", "Systematic", "Teamfight"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — JD Gaming
  // ══════════════════════════════════════════════════════════════════
  "xiaoxu": {
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight"] },
  },
  "junjia": {
    tagOverrides: { add: ["Objective", "Early Game", "Pathing"] },
  },
  "hongq": {
    // HongQ: solid JDG mid, 3x POTG. Improving carry player.
    tagOverrides: { add: ["Scaling", "Teamfight", "Flexible"] },
  },
  "gala": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // GALA: 8RP ADC. Systematic, scaling. Very stable and consistent.
    tagOverrides: { add: ["Late Game", "Systematic", "Stable", "Teamfight"] },
  },
  "vampire": {
    tagOverrides: { add: ["Vision", "Stable", "Systematic"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — LGD Gaming
  // ══════════════════════════════════════════════════════════════════
  "burdol": {
    tagOverrides: { add: ["Stable"] },
  },
  "heng": {
    tagOverrides: { add: ["Objective", "Pathing"] },
  },
  "tangyuan": {
    tagOverrides: { add: ["Scaling", "Flexible"] },
  },
  "shaoye": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "ycx": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — LNG Esports
  // ══════════════════════════════════════════════════════════════════
  "sheer": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "croco": {
    tagOverrides: { add: ["Objective", "Pathing", "Flexible"] },
  },
  "bulldog": {
    tagOverrides: { add: ["Scaling", "Teamfight", "Flexible"] },
  },
  "1xn": {
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Stable"] },
  },
  "missing": {
    tagOverrides: { add: ["Vision", "Teamfight"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — Ninjas in Pyjamas
  // ══════════════════════════════════════════════════════════════════
  "hoya": {
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight"] },
  },
  "guwon": {
    // Guwon: 3x POTG at NIP. Active playmaking jungler.
    tagOverrides: { add: ["Early Game", "Dive", "Objective"] },
  },
  "care": {
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Teamfight"] },
  },
  "assum": {
    // Assum: best NIP player, 3x POTM and 4x POTG. Strong ADC.
    tagOverrides: { add: ["Scaling", "Late Game", "Teamfight"] },
  },
  "zhuo": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — Oh My God
  // ══════════════════════════════════════════════════════════════════
  "hery": {
    tagOverrides: { add: ["Stable"] },
  },
  "re0": {
    tagOverrides: { add: ["Objective", "Pathing"] },
  },
  "haichao": {
    tagOverrides: { add: ["Scaling", "Flexible"] },
  },
  "starry": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "moham": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — Top Esports  ★ Group Ascend leaders
  // ══════════════════════════════════════════════════════════════════
  "369": {
    // 369: veteran stable top. Consistent teamfighter, not flashy.
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight", "Late Game"] },
  },
  "tian": {
    // Tian: 3x POTM and 3x POTG at TES, Best Jungle two weeks in a row.
    tagOverrides: { add: ["Early Game", "Snowball", "Dive", "Tempo"] },
  },
  "creme": {
    // Creme: strong mid at TES. Good laner and carry threat.
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Teamfight"] },
  },
  "jackeylove": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Lane Dominant", "Snowball", "Early Game", "Teamfight"] },
  },
  "fengyue": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — ThunderTalk Gaming
  // ══════════════════════════════════════════════════════════════════
  "ahn": {
    tagOverrides: { add: ["Stable", "Systematic"] },
  },
  "junhao": {
    tagOverrides: { add: ["Objective", "Pathing"] },
  },
  "heru": {
    tagOverrides: { add: ["Flexible", "Scaling"] },
  },
  "keshi": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "feather": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — Ultra Prime
  // ══════════════════════════════════════════════════════════════════
  "sasi": {
    tagOverrides: { add: ["Stable"] },
  },
  "climber": {
    tagOverrides: { add: ["Pathing"] },
  },
  "saber": {
    tagOverrides: { add: ["Flexible"] },
  },
  "hena": {
    tagOverrides: { add: ["Stable"] },
  },
  "xiaoxia": {
    tagOverrides: { add: ["Vision", "Flexible"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — Team WE
  // ══════════════════════════════════════════════════════════════════
  "cube": {
    tagOverrides: { add: ["Stable", "Systematic"] },
  },
  "monki": {
    tagOverrides: { add: ["Early Game"] },
  },
  "karis": {
    tagOverrides: { add: ["Scaling", "Flexible"] },
  },
  "about": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "erha": {
    tagOverrides: { add: ["Vision", "Systematic", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LPL — Weibo Gaming
  // ══════════════════════════════════════════════════════════════════
  "zika": {
    tagOverrides: { add: ["Stable", "Teamfight", "Systematic"] },
  },
  "jiejie": {
    tagOverrides: { add: ["Early Game", "Snowball", "Dive", "Tempo"] },
  },
  "xiaohu": {
    // Xiaohu: veteran stable mid. Systematic, strong late game.
    tagOverrides: { add: ["Stable", "Systematic", "Late Game", "Teamfight"] },
  },
  "elk": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    // Elk: 8RP ADC. Lane dominant and aggressive. NOT weakside.
    tagOverrides: { add: ["Lane Dominant", "Early Game", "Teamfight", "Snowball"] },
  },
  "hang": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCS — Cloud9  ★ 3-0 Spring co-1st
  // ══════════════════════════════════════════════════════════════════
  "thanatos": {
    // Best LCS top alongside Dhokla. C9 Week 1 Player of Week. Aggressive.
    tagOverrides: { add: ["Early Game", "Snowball", "Lane Dominant", "Dive"] },
  },
  "blaber": {
    tagOverrides: { add: ["Early Game", "Snowball", "Invader"] },
  },
  "apa": {
    tagOverrides: { add: ["Lane Dominant", "Scaling", "Flexible"] },
  },
  "zven": {
    // Zven: best LCS ADC. Veteran, systematic, consistent.
    tagOverrides: { add: ["Stable", "Systematic", "Late Game", "Teamfight"] },
  },
  "vulcan": {
    tagOverrides: { add: ["Vision", "Systematic"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCS — Team Liquid  ★ 3-0 Spring co-1st
  // ══════════════════════════════════════════════════════════════════
  "morgan": {
    tagOverrides: { add: ["Stable", "Systematic", "Teamfight"] },
  },
  "josedeodo": {
    tagOverrides: { add: ["Early Game", "Dive"] },
  },
  "quid": {
    // Quid: best LCS mid. Scaling playmaker.
    tagOverrides: { add: ["Scaling", "Lane Dominant", "Teamfight"] },
  },
  "yeon": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "corejj": {
    tagOverrides: { add: ["Vision", "Systematic", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCS — LYON  ★ Inspired: best LCS jungler by far
  // ══════════════════════════════════════════════════════════════════
  "dhokla": {
    // Dhokla at First Stand: poor stats (33% WR, -517 GD@15). Best LCS top
    // is debatable. More of a stable carry than aggressive carry.
    tagOverrides: { add: ["Stable", "Flexible", "Teamfight"] },
  },
  "inspired": {
    // Inspired: CLEARLY best LCS player. 50% FB% at First Stand, dominant.
    // High-carry, snowball jungler with exceptional early game.
    tagOverrides: { add: ["Early Game", "Snowball", "Invader", "Dive"] },
  },
  "saint": {
    tagOverrides: { add: ["Flexible", "Scaling"] },
  },
  "berserker": {
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Stable"] },
  },
  "isles": {
    // Isles: best LCS support. 43% VS% (very high), consistent.
    tagOverrides: { add: ["Vision", "Peel", "Systematic", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCS — Sentinels
  // ══════════════════════════════════════════════════════════════════
  "impact": {
    traits: [{ id: "weakside_ready", intensity: 2 }],
    noDerivedTraits: ["resource_hog"],
    tagOverrides: { add: ["Stable", "Systematic"] },
  },
  "hambak": {
    tagOverrides: { add: ["Pathing", "Objective"] },
  },
  "darkwings": {
    tagOverrides: { add: ["Flexible", "Scaling"] },
  },
  "rahel": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "huhi": {
    // Huhi: 3x MVP at SEN. Best SEN player.
    tagOverrides: { add: ["Vision", "Creative"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCS — FlyQuest
  // ══════════════════════════════════════════════════════════════════
  "gakgos": {
    tagOverrides: { add: ["Stable"] },
  },
  "gryffinn": {
    // Gryffinn: 3x MVP, 2x POTW at FLY. Clearly best FLY player.
    tagOverrides: { add: ["Early Game", "Snowball", "Invader"] },
  },
  "quad": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Flexible", "Scaling"] },
  },
  "massu": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "cryogen": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCS — Shopify Rebellion
  // ══════════════════════════════════════════════════════════════════
  "fudge": {
    tagOverrides: { add: ["Flexible", "Stable"] },
  },
  "contractz": {
    tagOverrides: { add: ["Pathing", "Objective"] },
  },
  "zinie": {
    tagOverrides: { add: ["Flexible"] },
  },
  "bvoy": {
    tagOverrides: { add: ["Stable", "Teamfight"] },
  },
  "ceos": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCS — Disguised
  // ══════════════════════════════════════════════════════════════════
  "castle": {
    tagOverrides: { add: ["Stable"] },
  },
  "kryra": {
    // KryRa: 2x MVP at DSG despite poor team record.
    tagOverrides: { add: ["Early Game", "Snowball"] },
  },
  "callme": {
    tagOverrides: { add: ["Flexible"] },
  },
  "sajed": {
    tagOverrides: { add: ["Stable"] },
  },
  "lyonz": {
    tagOverrides: { add: ["Vision"] },
  },

  // ══════════════════════════════════════════════════════════════════
  // LCS — Dignitas
  // ══════════════════════════════════════════════════════════════════
  "photon": {
    tagOverrides: { add: ["Stable"] },
  },
  "exyu": {
    tagOverrides: { add: ["Pathing"] },
  },
  "palafox": {
    tagOverrides: { add: ["Flexible"] },
  },
  "fbi": {
    traits: [{ id: "resource_hog" }],
    noDerivedTraits: ["weakside_ready", "enabler"],
    tagOverrides: { add: ["Stable"] },
  },
  "ignar": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },
  // PLAYER_TRAITS §1.5: corectură manuală.
  "bwipo": {
    traits: [{ id: "weakside_ready", intensity: 2 }],
    noDerivedTraits: ["resource_hog"],
  },
  // ══════════════════════════════════════════════════════════════════
  // FREE AGENTS — NEW_PLAYERS_2027
  // ══════════════════════════════════════════════════════════════════
  // Tag-urile vin din statisticile 2026 (percentile pe rol, NEW_PLAYERS_2027_DATA §2). Fără traits manuale:
  // trait-urile li se derivă față de cei 225 (NEW_PLAYERS_2027 §4).
  "soboro": {
    tagOverrides: { add: ["Lane Dominant", "Stable"] },
  },
  "zest": {
    tagOverrides: { add: ["Lane Dominant", "Stable"] },
  },
  "adam": {
    tagOverrides: { add: ["Scaling"] },
  },
  "kryze": {
    tagOverrides: { add: ["Lane Dominant", "Stable", "Snowball"] },
  },
  "oscarinin": {
    tagOverrides: { add: ["Stable"] },
  },
  "thayger": {
    tagOverrides: { add: ["Early Game", "Vision", "Teamfight"] },
  },
  "daglas": {
    tagOverrides: { add: ["Vision", "Teamfight"] },
  },
  "zicssi": {
    tagOverrides: { add: ["Early Game", "Vision", "Snowball"] },
  },
  "feisty": {
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Stable"] },
  },
  "guti": {
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Stable"] },
  },
  "fiesta": {
    tagOverrides: { add: ["Lane Dominant"] },
  },
  "kamiloo": {
    tagOverrides: { add: ["Lane Dominant", "Stable", "Snowball"] },
  },
  "slowq": {
    tagOverrides: { add: ["Scaling"] },
  },
  "doggo": {
    tagOverrides: { add: ["Lane Dominant", "Stable"] },
  },
  "hype": {
    tagOverrides: { add: ["Teamfight", "Scaling", "Stable"] },
  },
  "harpoon": {
    tagOverrides: { add: ["Lane Dominant", "Snowball"] },
  },
  "flakked": {
    tagOverrides: { add: ["Teamfight", "Scaling", "Stable"] },
  },
  "3xa": {
    tagOverrides: { add: ["Scaling", "Stable"] },
  },
  "piero": {
    tagOverrides: { add: ["Vision", "Stable", "Snowball"] },
  },
  "targamas": {
    tagOverrides: { add: ["Flexible"] },
  },
  "stend": {
    tagOverrides: { add: ["Vision", "Teamfight"] },
  },
  "frog": {
    tagOverrides: { add: ["Stable"] },
  },
  "horder": {
    tagOverrides: { add: ["Lane Dominant", "Stable", "Snowball"] },
  },
  "zamudo": {
    tagOverrides: { add: ["Lane Dominant"] },
  },
  "srtty": {
    tagOverrides: { add: ["Flexible"] },
  },
  "armao": {
    tagOverrides: { add: ["Vision", "Teamfight", "Stable"] },
  },
  "yukino": {
    tagOverrides: { add: ["Early Game", "Vision", "Teamfight"] },
  },
  "loki": {
    tagOverrides: { add: ["Teamfight", "Scaling", "Stable"] },
  },
  "hwichan": {
    tagOverrides: { add: ["Lane Dominant", "Teamfight"] },
  },
  "toasty": {
    tagOverrides: { add: ["Scaling", "Snowball"] },
  },
  "tactical": {
    tagOverrides: { add: ["Lane Dominant", "Stable"] },
  },
  "yakkey": {
    tagOverrides: { add: ["Scaling", "Stable"] },
  },
  "ackerman": {
    tagOverrides: { add: ["Vision", "Stable", "Snowball"] },
  },
  "zeyzal": {
    tagOverrides: { add: ["Stable"] },
  },
  "mixtsure": {
    tagOverrides: { add: ["Teamfight", "Snowball"] },
  },
  "sharvel": {
    tagOverrides: { add: ["Early Game", "Vision", "Teamfight"] },
  },
  "vincenzo": {
    tagOverrides: { add: ["Teamfight"] },
  },
  "haetae": {
    tagOverrides: { add: ["Lane Dominant"] },
  },
  "calix": {
    tagOverrides: { add: ["Flexible"] },
  },
  "cloud": {
    tagOverrides: { add: ["Vision", "Teamfight", "Stable"] },
  },
  "bluffing": {
    tagOverrides: { add: ["Vision", "Teamfight", "Stable"] },
  },
  "quantum": {
    tagOverrides: { add: ["Flexible"] },
  },
  "zuian": {
    tagOverrides: { add: ["Lane Dominant"] },
  },
  "wenbo": {
    tagOverrides: { add: ["Stable"] },
  },
  "beichuan": {
    tagOverrides: { add: ["Flexible"] },
  },
  "tyrion": {
    tagOverrides: { add: ["Flexible"] },
  },
  "weiwei": {
    tagOverrides: { add: ["Vision", "Teamfight"] },
  },
  "nia": {
    tagOverrides: { add: ["Scaling"] },
  },
  "sinian": {
    tagOverrides: { add: ["Teamfight"] },
  },
  "lp": {
    tagOverrides: { add: ["Flexible"] },
  },
  "photic": {
    tagOverrides: { add: ["Teamfight", "Scaling", "Stable"] },
  },
  "crisp": {
    tagOverrides: { add: ["Vision", "Teamfight", "Stable"] },
  },
  "ming": {
    tagOverrides: { add: ["Flexible"] },
  },
  "jwei": {
    tagOverrides: { add: ["Vision", "Stable"] },
  },
  "carlsen": {
    tagOverrides: { add: ["Lane Dominant", "Stable", "Snowball"] },
  },
  "tao": {
    tagOverrides: { add: ["Flexible"] },
  },
  "jool": {
    tagOverrides: { add: ["Lane Dominant", "Snowball"] },
  },
  "omon": {
    tagOverrides: { add: ["Lane Dominant", "Snowball"] },
  },
  "toffe": {
    tagOverrides: { add: ["Scaling", "Stable"] },
  },
  "aetinoth": {
    tagOverrides: { add: ["Lane Dominant", "Snowball"] },
  },
  "looki": {
    tagOverrides: { add: ["Teamfight", "Scaling", "Stable"] },
  },
  "cypher": {
    tagOverrides: { add: ["Scaling"] },
  },
  "ruep": {
    tagOverrides: { add: ["Lane Dominant", "Teamfight", "Stable"] },
  },
  "myrtus": {
    tagOverrides: { add: ["Flexible"] },
  },
  "prime": {
    tagOverrides: { add: ["Stable", "Snowball"] },
  },
  "carry": {
    tagOverrides: { add: ["Vision", "Teamfight", "Stable"] },
  },
  "thumb": {
    tagOverrides: { add: ["Flexible"] },
  },
  "nightslayer": {
    tagOverrides: { add: ["Lane Dominant", "Stable"] },
  },
  "kozi": {
    tagOverrides: { add: ["Lane Dominant", "Stable"] },
  },
  "app": {
    tagOverrides: { add: ["Lane Dominant", "Stable", "Snowball"] },
  },
  "th3antonio": {
    tagOverrides: { add: ["Flexible"] },
  },
  "pasameelcelo": {
    tagOverrides: { add: ["Flexible"] },
  },
  "13": {
    tagOverrides: { add: ["Scaling"] },
  },
  "levy": {
    tagOverrides: { add: ["Flexible"] },
  },
};