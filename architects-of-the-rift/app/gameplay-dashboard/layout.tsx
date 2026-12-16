import OtherLeaguesRunner from "@/components/OtherLeaguesRunner";
import StorageJournalRecovery from "@/components/StorageJournalRecovery";
import RequireSave from "@/components/RequireSave";

// INTERNATIONALS §3.2: layout-ul comun al zonei de joc rămâne montat la navigarea dintre dashboard și draft, deci
// simularea celorlalte ligi continuă în fundal. STORAGE_SAFETY §2: jurnalul unui commit întrerupt se aplică primul.
// PLAYTEST_2 A2: fără salvare, redirecționare la pagina de start.
export default function GameplayLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <StorageJournalRecovery />
      <RequireSave>
        {children}
        <OtherLeaguesRunner />
      </RequireSave>
    </>
  );
}
