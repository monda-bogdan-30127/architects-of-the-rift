export type FinalsMvpResult = {
  /** §10: pentru premiul din rift-awards (lipsă în valorile salvate înainte). */
  playerId?: string;
  playerName: string;
  team: string;
  grade: number;
};

/** PLAYTEST_1_FIXES §7: o rundă de program din bracket (1, 2, …); ultima e finala, care încheie split-ul. */
export type PlayoffDialogState = {
  open: boolean;
  round: number;
  /** „Upper Round 1”, „Grand Final”, „Quarterfinals” (formatul vechi). */
  roundLabel: string;
  isFinal: boolean;
  results: string[];
  finalsMvp?: FinalsMvpResult;
};
