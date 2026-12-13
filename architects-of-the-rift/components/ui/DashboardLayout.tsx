"use client";

import DashboardSidebar from "@/components/ui/DashboardSidebar";
import RegionalStandings from "@/components/ui/RegionalStandings";

// UI_FIXES_2 A1: același cadru pe Games Schedule, Rosters și Award Race. Coloanele laterale au exact lățimea
// componentelor (sidebar 88, clasament 240), deci coloana centrală are 728 px pe toate paginile.
export const DASHBOARD_GRID = "88px minmax(0, 1fr) 240px";

type DashboardLayoutProps = {
  header: React.ReactNode;
  region: string;
  children: React.ReactNode;
  /** INTERNATIONALS §5.2: coloana din dreapta în modul turneu (grupele, Swiss-ul, bracket-ul) în locul clasamentului. */
  aside?: React.ReactNode;
};

export default function DashboardLayout({ header, region, children, aside }: DashboardLayoutProps) {
  return (
    <main className="min-h-screen bg-[var(--bg-main)] text-[var(--text-primary)]">
      <div
        style={{
          display: "grid",
          gridTemplateColumns: DASHBOARD_GRID,
          columnGap: 32,
          alignItems: "start",
          width: 1120,
          padding: "16px 0",
        }}
      >
        {/* Sticky-ul coloanelor laterale stă doar aici (nu și în componente). */}
        <div style={{ position: "sticky", top: 16, alignSelf: "start" }}>
          <DashboardSidebar />
        </div>

        <div className="flex min-w-0 flex-col" style={{ gap: 24 }}>
          {header}
          <div data-page-content className="min-w-0">
            {children}
          </div>
        </div>

        <div style={{ position: "sticky", top: 16, alignSelf: "start" }}>
          {aside ?? <RegionalStandings region={region} />}
        </div>
      </div>
    </main>
  );
}
