"use client";

import Button from "@/components/ui/Button";

// UI_FIXES_2 A4: același cadru pe Choose Your Region, Choose Your Team și Build Your Roster: padding-top 64,
// rândul BACK la același y (gol unde nu există back), blocul de titlu (subtitlu `body` deasupra, apoi h1) la același y.

/** Înălțimea rândului BACK (butonul text: 12 + 20 + 12), păstrată și când rândul e gol. */
const BACK_ROW_HEIGHT = 44;

type SetupLayoutProps = {
  /** Fără onBack, rândul rămâne ca spațiu gol, ca titlul să nu sară. */
  onBack?: () => void;
  backLabel?: string;
  subtitle?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  align?: "center" | "left";
  /** Distanța dintre blocul de titlu și conținut. */
  contentGap?: number;
  /**
   * Pagina are înălțimea ecranului: conținutul ia restul și își face singur scroll-ul (Build Your Roster).
   * `bottomInset` lasă loc pentru bara fixă de jos.
   */
  fill?: boolean;
  bottomInset?: number;
  children: React.ReactNode;
};

export default function SetupLayout({
  onBack,
  backLabel = "BACK",
  subtitle,
  title,
  description,
  align = "center",
  contentGap = 32,
  fill = false,
  bottomInset = 64,
  children,
}: SetupLayoutProps) {
  const centered = align === "center";

  return (
    <main
      style={{
        paddingTop: 64,
        paddingBottom: bottomInset,
        display: "flex",
        flexDirection: "column",
        ...(fill ? { height: "100dvh", overflow: "hidden" } : {}),
      }}
    >
      <div style={{ height: BACK_ROW_HEIGHT, flexShrink: 0, display: "flex", alignItems: "center" }}>
        {onBack ? (
          <Button variant="text" onClick={onBack}>
            {backLabel}
          </Button>
        ) : null}
      </div>

      <div
        data-title-block
        className={`flex flex-col gap-[4px] ${centered ? "items-center text-center" : "items-start text-left"}`}
        style={{ marginTop: 32, marginBottom: contentGap, flexShrink: 0 }}
      >
        {subtitle ? <p className="body text-[var(--text-secondary)]">{subtitle}</p> : null}
        <h1 className="h1 text-[var(--text-primary)]">{title}</h1>
        {/* Pe paginile aliniate stânga (Build Your Roster) descrierea folosește toată lățimea: un rând mai puțin, spațiu pentru tabel. */}
        {description ? (
          <div className="body text-[var(--text-secondary)]" style={{ marginTop: 4, maxWidth: centered ? 680 : undefined }}>
            {description}
          </div>
        ) : null}
      </div>

      <div style={fill ? { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" } : undefined}>{children}</div>
    </main>
  );
}
