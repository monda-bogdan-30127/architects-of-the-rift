"use client";

import { HelpLinksContext } from "@/components/ui/helpLinksContext";

/** PLAYTEST_2 A2: în paginile de setup, sfaturile și InfoTip-urile nu duc spre Help. */
export default function SetupHelpLinks({ children }: { children: React.ReactNode }) {
  return <HelpLinksContext value="setup">{children}</HelpLinksContext>;
}
