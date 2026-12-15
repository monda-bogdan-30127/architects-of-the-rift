// CLEANUP §7 — dimensiunile și stilurile paginii de draft a seriei (mutate din page.tsx, neschimbate).

export const CHAMPION_CARD_SIZE = 86;
export const CHAMPION_CARD_GAP = 5;
export const CHAMPION_GRID_COLUMNS = 6;
export const MINI_SLOT_SIZE = 34;
/** §7.3: hover-ul pe campion apare după atât. */
export const HOVER_DELAY_MS = 250;

// ─── Draft-specific scoped styles ─────────────────────────────────────────────
// Only styles that can't be expressed with existing globals.css classes.
export const DRAFT_STYLES = `
  .draft-pick-slot {
    position: relative;
    overflow: hidden;
    clip-path: polygon(0 0, 94% 0, 100% 6%, 100% 100%, 0 100%);
    transition: box-shadow 0.2s ease;
  }
  .draft-pick-slot-right {
    clip-path: polygon(0 0, 100% 0, 100% 100%, 6% 100%, 0 94%);
  }
  .draft-pick-slot-active {
    box-shadow: 0 0 0 1px var(--primary), 0 0 14px rgba(16,228,249,0.25);
  }
  .draft-champ-btn {
    transition: transform 0.12s ease, filter 0.12s ease;
  }
  .draft-champ-btn:not([aria-disabled="true"]):hover .draft-champ-img {
    filter: brightness(1.18);
    transform: scale(1.03);
  }
  .draft-champ-btn[aria-disabled="true"] {
    cursor: not-allowed;
  }
  .draft-champ-img {
    transition: filter 0.12s ease, transform 0.12s ease;
  }
  .draft-ban-active {
    box-shadow: 0 0 0 1px var(--danger), 0 0 8px rgba(239,68,68,0.3);
  }
  .draft-lock-btn {
    background: var(--primary);
    color: var(--bg-main);
    font-family: "Spiegel", sans-serif;
    font-size: 14px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    border: none;
    padding: 11px 44px;
    clip-path: polygon(10px 0%, 100% 0%, calc(100% - 10px) 100%, 0% 100%);
    cursor: pointer;
    transition: background 0.15s ease, box-shadow 0.15s ease;
  }
  .draft-lock-btn:hover:not(:disabled) {
    background: var(--primary-hover);
    box-shadow: 0 0 20px rgba(16,228,249,0.35);
  }
  .draft-lock-btn:disabled {
    background: var(--bg-elevated);
    color: var(--text-muted);
    box-shadow: none;
    cursor: not-allowed;
  }
  .draft-ready-btn {
    background: transparent;
    color: var(--primary);
    font-family: "Spiegel", sans-serif;
    font-size: 14px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    border: 1px solid var(--primary);
    padding: 11px 36px;
    clip-path: polygon(10px 0%, 100% 0%, calc(100% - 10px) 100%, 0% 100%);
    cursor: pointer;
    transition: background 0.15s ease, box-shadow 0.15s ease;
  }
  .draft-ready-btn:hover:not(:disabled) {
    background: rgba(16,228,249,0.08);
    box-shadow: 0 0 14px rgba(16,228,249,0.2);
  }
  .draft-ready-btn:disabled {
    border-color: var(--border-default);
    color: var(--text-muted);
    box-shadow: none;
    cursor: not-allowed;
  }
  .draft-ready-btn[aria-busy="true"] {
    position: relative;
    border-color: var(--primary);
    cursor: wait;
  }
  .draft-scroll::-webkit-scrollbar { width: 3px; }
  .draft-scroll::-webkit-scrollbar-track { background: transparent; }
  .draft-scroll::-webkit-scrollbar-thumb { background: var(--border-default); border-radius: 2px; }
  .draft-filter-btn { transition: opacity 0.15s ease, filter 0.15s ease; }
  .draft-filter-btn:hover { opacity: 0.85 !important; }
  @keyframes draft-pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.4; }
  }
  .draft-picking-pulse { animation: draft-pulse 1.4s ease-in-out infinite; }

  @keyframes draft-side-glow {
    0%, 100% { box-shadow: inset 0 0 20px rgba(16,228,249,0.04); }
    50%      { box-shadow: inset 0 0 30px rgba(16,228,249,0.10); }
  }
  .draft-active-side {
    animation: draft-side-glow 2.4s ease-in-out infinite;
  }

  /* ── Custom mastery tooltip (0.4s delay, position-aware) ──────────────── */
  [data-mastery-tip] {
    position: relative;
  }
  [data-mastery-tip]::after {
    content: attr(data-mastery-tip);
    position: absolute;
    bottom: calc(100% + 6px);
    padding: 5px 10px;
    border-radius: 6px;
    background: rgba(20,20,26,0.94);
    border: 1px solid rgba(255,255,255,0.12);
    color: rgba(255,255,255,0.88);
    font-size: 11px;
    font-weight: 500;
    font-family: "Spiegel", sans-serif;
    letter-spacing: 0.02em;
    line-height: 1.3;
    white-space: nowrap;
    pointer-events: none;
    z-index: 50;
    opacity: 0;
    transition: opacity 0.12s ease 0s;
  }
  [data-mastery-tip]:hover::after {
    opacity: 1;
    transition: opacity 0.12s ease 0.4s;
  }
  [data-tip-align="left"]::after  { left: 0; }
  [data-tip-align="center"]::after { left: 50%; transform: translateX(-50%); }
  [data-tip-align="right"]::after  { right: 0; }
`;
