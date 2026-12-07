import { createChampion } from "./_helpers";

export const rammus = createChampion({
  id: "rammus",
  name: "Rammus",
  image: "/champions/rammus.png",
  roles: ["jungle"],
  damageProfile: ["AP"],
  attackType: "melee",

  offers: [
    { type: "sustainedDamage", strength: 1 },
    { type: "frontline", strength: 5 },
    { type: "antiDive", strength: 4 },
    { type: "engage", strength: 3 }
  ],

  needs: [
    { type: "followUp", priority: 1 }
  ],

  weaknesses: [
    { exposedTo: "antiTank", severity: 3 },
    { exposedTo: "disengage", severity: 2 },
    { exposedTo: "sustainedDamage", severity: 2 },
    { exposedTo: "zoneControl", severity: 1 },
    { exposedTo: "sideLanePressure", severity: 1 },
  ],

  playerScaling: { mec: 2, mac: 4, tfg: 3, iq: 4 },

  stats: {
    picks: 0,
    bans: 0,
    presence: 0,
    prioScore: 0,
    wins: 0,
    losses: 0,
    proWinRate: null,
    kda: null,
    avgBanTurn: null,
    avgPickRound: null,
    blindPickRate: null,
    averageGameTime: null,
    csPerMinute: null,
    damagePerMinute: null,
    goldPerMinute: null,
    csDiffAt15: null,
    goldDiffAt15: null,
    xpDiffAt15: null,
    soloqKrChallengerWinRate: 52.6,
  },

  roleData: {
    jungle: {
      resourceDemand: 2,
      goodVs: [
        { championId: "master-yi", level: 3, phase: "all", note: "W (armor + reflected damage) and taunt shut down an auto-attack champion" },
        { championId: "graves", level: 2, phase: "all", note: "Armor and taunt vs AD damage" },
        { championId: "khazix", level: 2, phase: "all", note: "Armor and taunt; can't be isolated" },
        { championId: "rengar", level: 2, phase: "all", note: "Armor and taunt; can't be one-shot" },
      ],
      stats: null,
    },
  },
});
