import OtherLeaguesRunner from "@/components/OtherLeaguesRunner";

// INTERNATIONALS §3.2: layout-ul comun al zonei de joc rămâne montat la navigarea dintre dashboard și draft, deci
// simularea celorlalte ligi continuă în fundal.
export default function GameplayLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <OtherLeaguesRunner />
    </>
  );
}
