import { createChampion } from "./_helpers";

export const chogath = createChampion({
  id: "chogath",
  name: "Cho'Gath",
  image: "/champions/cho'gath.png",
  roles: ["top", "jungle", "mid"],
  damageProfile: ["AP", "TRUE"],
  attackType: "melee",

  synergyWith: [
    { championId: "janna", score: 4 },
    { championId: "xayah", score: 5 },
    { championId: "rakan", score: 5 },
    { championId: "zac", score: 4 },
    { championId: "maokai", score: 4 },
    { championId: "cassiopeia", score: 4 },
    { championId: "ashe", score: 4 },
    { championId: "vi", score: 3 },
  ],

  offers: [
    { type: "burstDamage", strength: 2 },
    { type: "antiTank", strength: 3 },
    { type: "frontline", strength: 5 },
    { type: "pick", strength: 3 },
    { type: "zoneControl", strength: 3 }
  ],

  needs: [
    { type: "followUp", priority: 1 },
    { type: "sustainedDamage", priority: 1 }
  ],

  weaknesses: [
    { exposedTo: "antiTank", severity: 2 },
    { exposedTo: "pick", severity: 2 },
    { exposedTo: "disengage", severity: 2 },
    { exposedTo: "sustainedDamage", severity: 2 },
    { exposedTo: "zoneControl", severity: 1 },
    { exposedTo: "sideLanePressure", severity: 1 },
  ],

  playerScaling: { mec: 3, tfg: 3, con: 3, iq: 2 },

  stats: {
    picks: 2,
    bans: 0,
    presence: 2,
    prioScore: 1,
    wins: 1,
    losses: 1,
    proWinRate: 50,
    kda: 3,
    avgBanTurn: null,
    avgPickRound: 3,
    blindPickRate: 0,
    averageGameTime: "35:26",
    csPerMinute: 7.1,
    damagePerMinute: 414,
    goldPerMinute: 392,
    csDiffAt15: -10,
    goldDiffAt15: -630,
    xpDiffAt15: -488,
    soloqKrChallengerWinRate: 53.39,
  },

  roleData: {
    top: {
      resourceDemand: 2,
      goodVs: [
        { championId: "jayce", level: 2, phase: "late" },
      ],
      stats: null,
    },
    jungle: {
      resourceDemand: 2,
      goodVs: [],
      stats: {
        picks: 2,
        bans: null,
        presence: 2,
        prioScore: 1,
        wins: 1,
        losses: 1,
        proWinRate: 50,
        kda: 3,
        avgBanTurn: null,
        avgPickRound: 3,
        blindPickRate: 0,
        averageGameTime: "35:26",
        csPerMinute: 7.1,
        damagePerMinute: 414,
        goldPerMinute: 392,
        csDiffAt15: -10,
        goldDiffAt15: -630,
        xpDiffAt15: -488,
        soloqKrChallengerWinRate: null,
      },
    },
    mid: {
      goodVs: [
        { championId: "katarina", level: 2, phase: "all", note: "The silence and knock-up interrupt Katarina's R" },
      ],
      stats: null,
    },
  },
});
