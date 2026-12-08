export type TeamIdentity = {
  preferredStyles: Array<"front-to-back" | "pick" | "dive" | "poke" | "teamfight" | "protect-carry" | "balanced">;
  preferredTags: string[];
  avoidTags?: string[];
  riskLevel: number;
  creativity: number;
  discipline: number;
  comfortBias: number;
  flexBias: number;
  counterpickBias: number;
  earlyPriorityBias: number;
};

export type Team = {
  id: string;
  slug: string;
  name: string;
  abbreviation: string;
  region: "lck" | "lec" | "lpl" | "lcs";
  logo: string;
  /** UI_FIXES_1 §7: logo închis la culoare → se afișează într-un cerc alb (TeamLogo). */
  logoOnLight?: true;
  sortOrder: number;
  identity?: TeamIdentity;
  isPlayerControlled?: boolean;
};
