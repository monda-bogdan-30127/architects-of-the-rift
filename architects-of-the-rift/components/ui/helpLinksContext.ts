"use client";

// DRAFT_LOCK §3 + PLAYTEST_2 A2 — unde un link spre Help ar scoate userul dintr-un flux care nu se poate relua:
// pagina seriei (blocată) și setup-ul (Choose Your Team / Build Your Roster, nesalvate încă). Acolo InfoTip arată
// textul lung din glosar în locul linkului „More in Help”, iar sfaturile nu au linkuri.

import { createContext, useContext } from "react";

export type HelpLinkMode = "links" | "series" | "setup";

export const HelpLinksContext = createContext<HelpLinkMode>("links");

export const useHelpLinkMode = () => useContext(HelpLinksContext);
