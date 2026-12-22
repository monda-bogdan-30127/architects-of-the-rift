import Image from "next/image";
import { CUSTOM_TEAM_ID, CUSTOM_TEAM_LOGO, getTeamBySlug } from "@/app/data/teamRegistry";
import { readCustomTeamLogo, readableTextColor } from "@/app/utils/customTeamLogo";

/**
 * UI_FIXES_1 §7 — logo-ul unei echipe la o mărime fixă. Logo-urile închise la culoare (`logoOnLight` în teams.ts:
 * GX, IG, SR, BRO, TL, DNS) stau într-un cerc alb, cu padding ~13% din mărime, ca să se vadă pe fundalul închis.
 */
export type TeamLogoSource = {
  logo: string;
  name?: string;
  abbreviation?: string;
  logoOnLight?: boolean;
  logoScale?: number;
  /** GAME_SETUP §6.1: culoarea echipei create (badge-ul). */
  color?: string;
  /** GAME_SETUP §6.1: logo-ul echipei create, dat explicit (preview-ul din setup); lipsă = cel salvat. */
  customLogo?: string | null;
};

const DEFAULT_CUSTOM_COLOR = "#10E4F9";

/**
 * GAME_SETUP §6.1 — echipa creată: logo-ul încărcat (data URL) sau un badge cu abrevierea pe culoarea echipei.
 * Culoarea și abrevierea lipsă (obiecte copiate doar cu `logo`) vin din registru.
 */
function CustomTeamLogo({ team, size, className }: { team: TeamLogoSource; size: number; className?: string }) {
  const registered = getTeamBySlug(CUSTOM_TEAM_ID);
  const color = team.color ?? registered?.color ?? DEFAULT_CUSTOM_COLOR;
  const abbreviation = team.abbreviation ?? registered?.abbreviation ?? "";
  const image = team.customLogo !== undefined ? team.customLogo : readCustomTeamLogo();
  const alt = team.name ?? registered?.name ?? abbreviation;
  if (image) {
    return (
      <div className={`relative shrink-0 ${className ?? ""}`} style={{ width: size, height: size }} data-custom-team-logo>
        {/* Data URL din salvare: next/image nu ajută aici. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image} alt={alt} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
      </div>
    );
  }
  return (
    <div
      className={`shrink-0 ${className ?? ""}`}
      role="img"
      aria-label={alt}
      data-custom-team-logo
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.22),
        background: color,
        color: readableTextColor(color),
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: '"Spiegel", sans-serif',
        fontWeight: 800,
        letterSpacing: "0.02em",
        fontSize: Math.max(6, Math.round((size * (abbreviation.length > 3 ? 0.3 : 0.36)))),
        lineHeight: 1,
        overflow: "hidden",
      }}
    >
      {abbreviation}
    </div>
  );
}

export default function TeamLogo({ team, size, className }: { team: TeamLogoSource; size: number; className?: string }) {
  if (team.logo === CUSTOM_TEAM_LOGO) return <CustomTeamLogo team={team} size={size} className={className} />;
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
