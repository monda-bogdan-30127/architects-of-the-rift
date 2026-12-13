import OtherLeaguesRunner from "@/components/OtherLeaguesRunner";
import StorageJournalRecovery from "@/components/StorageJournalRecovery";

// INTERNATIONALS §3.2: layout-ul comun al zonei de joc rămâne montat la navigarea dintre dashboard și draft, deci
// simularea celorlalte ligi continuă în fundal. STORAGE_SAFETY §2: jurnalul unui commit întrerupt se aplică primul.
export default function GameplayLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <StorageJournalRecovery />
      {children}
      <OtherLeaguesRunner />
    </>
  );
}
