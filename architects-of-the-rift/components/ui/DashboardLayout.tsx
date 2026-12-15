"use client";

import DashboardSidebar from "@/components/ui/DashboardSidebar";
import RegionalStandings from "@/components/ui/RegionalStandings";
import InternationalStandings from "@/components/ui/InternationalStandings";
import SlumpDialog from "@/components/ui/SlumpDialog";
import { useActiveInternational } from "@/app/hooks/useActiveInternational";

// UI_FIXES_2 A1: același cadru pe Games Schedule, Rosters și Award Race. Coloanele laterale au exact lățimea
// componentelor (sidebar 88, clasament 240), deci coloana centrală are 728 px pe toate paginile.
const DASHBOARD_GRID = "88px minmax(0, 1fr) 240px";

type DashboardLayoutProps = {
  header: React.ReactNode;
  region: string;
  children: React.ReactNode;
};

/**
 * Coloana din dreapta: cât ține o internațională, clasamentul turneului pe toate paginile dashboard-ului
 * (SPIRIT_VOLATILITY, anexa; înainte, doar Games Schedule și Rosters); altfel „Region Standings”.
 */
export default function DashboardLayout({ header, region, children }: DashboardLayoutProps) {
  const international = useActiveInternational();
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
          {international === undefined ? null : international ? (
            <InternationalStandings
              title={`${international.label} Standings`}
              state={international.state}
              view={international.view}
              seriesState={international.seriesState}
              controlledTeamSlug={international.controlledTeamSlug}
            />
          ) : (
            <RegionalStandings region={region} />
          )}
        </div>
      </div>
      {/* SPIRIT_VOLATILITY §5.1: slump-ul început în ultima serie, înaintea oricărui alt dialog. */}
      <SlumpDialog />
    </main>
  );
}
