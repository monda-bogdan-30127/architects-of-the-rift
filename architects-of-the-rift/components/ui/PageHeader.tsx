"use client";

// UI_FIXES_2 A2: antetul comun al paginilor de dashboard (eticheta, titlul, subtitlul și acțiunile opționale).

/** Eticheta de deasupra titlului, aceeași pe toate paginile: „{Team} Dashboard”. */
export function getDashboardLabel(team: { name: string } | null | undefined): string {
  return team?.name ? `${team.name} Dashboard` : "Gameplay Dashboard";
}

type PageHeaderProps = {
  label: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Aliniat dreapta, pe rândul titlului. */
  actions?: React.ReactNode;
  /** UI_FIXES_2 B1: programul citește înălțimea reală a antetului (offset-ul auto-scroll-ului). */
  headerRef?: React.Ref<HTMLElement>;
};

export default function PageHeader({ label, title, subtitle, actions, headerRef }: PageHeaderProps) {
  return (
    <header
      ref={headerRef}
      // Sticky la top 0; padding-ul de sus (anulat cu margin) ține eticheta la 16 px de margine și când e lipit.
      className="bg-[var(--bg-main)]"
      style={{ position: "sticky", top: 0, zIndex: 20, marginTop: -16, paddingTop: 16, paddingBottom: 8 }}
    >
      <div className="flex flex-col gap-[8px]">
        <p data-page-label className="body-small text-[var(--text-primary)]">
          {label}
        </p>
        <div className="flex items-end justify-between gap-[16px]">
          <h1 className="h1 min-w-0 text-[var(--text-primary)]">{title}</h1>
          {actions ? <div className="shrink-0">{actions}</div> : null}
        </div>
        {subtitle ? <div className="body-small text-[var(--text-secondary)]">{subtitle}</div> : null}
      </div>
    </header>
  );
}
