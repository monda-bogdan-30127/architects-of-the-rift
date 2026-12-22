import SetupHelpLinks from "@/components/ui/SetupHelpLinks";

// PLAYTEST_2 A2: setup-ul nu are linkuri spre Help (alegerile de aici nu sunt salvate încă).
export default function SetupRouteLayout({ children }: { children: React.ReactNode }) {
  return <SetupHelpLinks>{children}</SetupHelpLinks>;
}
