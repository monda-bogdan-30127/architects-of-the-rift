"use client";

// DRAFT_LOCK §3 — pagina seriei (draft și rezultate) e blocată: nimic din ea nu duce în altă pagină. Pagina setează
// contextul; InfoTip arată textul lung din glosar în locul linkului „More in Help”, iar sfaturile nu mai au linkuri.

import { createContext, useContext } from "react";

export const InSeriesContext = createContext(false);

export const useInSeries = () => useContext(InSeriesContext);
