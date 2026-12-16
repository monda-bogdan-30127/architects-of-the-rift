import Image from "next/image";

/**
 * UI_FIXES_1 §7 — logo-ul unei echipe la o mărime fixă. Logo-urile închise la culoare (`logoOnLight` în teams.ts:
 * GX, IG, SR, BRO, TL, DNS) stau într-un cerc alb, cu padding ~13% din mărime, ca să se vadă pe fundalul închis.
 */
export type TeamLogoSource = { logo: string; name?: string; abbreviation?: string; logoOnLight?: boolean; logoScale?: number };

export default function TeamLogo({ team, size, className }: { team: TeamLogoSource; size: number; className?: string }) {
  const alt = team.name ?? team.abbreviation ?? "";
  if (!team.logoOnLight) {
    // PLAYTEST_2 C5: `logoScale` mărește semnul unei imagini cu mult spațiu gol (SK), tăiat la cadru.
    const scale = team.logoScale ?? 1;
    return (
      <div className={`relative shrink-0 ${scale !== 1 ? "overflow-hidden" : ""} ${className ?? ""}`} style={{ width: size, height: size }}>
        <Image src={team.logo} alt={alt} fill sizes={`${Math.round(size * scale)}px`} style={{ objectFit: "contain", transform: scale !== 1 ? `scale(${scale})` : undefined }} />
      </div>
    );
  }
  const padding = Math.max(2, Math.round(size * 0.13));
  return (
    <div
      className={`shrink-0 ${className ?? ""}`}
      style={{ width: size, height: size, borderRadius: "50%", background: "#fff", padding, boxSizing: "border-box" }}
    >
      <div className="relative h-full w-full">
        <Image src={team.logo} alt={alt} fill sizes={`${size}px`} style={{ objectFit: "contain" }} />
      </div>
    </div>
  );
}
