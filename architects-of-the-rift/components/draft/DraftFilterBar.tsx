// CLEANUP §7 — bara de filtre a draftului: rolurile, DETAILS și căutarea (mutată din page.tsx).

import Image from "next/image";
import type { Role } from "@/app/types/champion";

const FILTERS: Array<{ key: Role | "all"; label: string; icon: string }> = [
  { key: "top", label: "TOP", icon: "/pictures/filter-tag.png" },
  { key: "jungle", label: "JG", icon: "/pictures/filter-tag-1.png" },
  { key: "mid", label: "MID", icon: "/pictures/filter-tag-2.png" },
  { key: "adc", label: "ADC", icon: "/pictures/filter-tag-3.png" },
  { key: "support", label: "SUP", icon: "/pictures/filter-tag-4.png" },
];

export default function DraftFilterBar({
  roleFilter, onFilterToggle, details, onToggleDetails, search, onSearchChange, hideDetails = false,
}: {
  /** GAME_SETUP §3: în Hard, butonul DETAILS nu există. */
  hideDetails?: boolean;
  roleFilter: Role | "all";
  onFilterToggle: (nextFilter: Role | "all") => void;
  /** ONBOARDING §4: modul DETAILS. */
  details: boolean;
  onToggleDetails: () => void;
  search: string;
  onSearchChange: (value: string) => void;
}) {
  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "8px 14px 6px",
      borderBottom: "1px solid var(--divider)",
      flexShrink: 0,
    }}>
      <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
        {FILTERS.map((f) => {
          const isActive = roleFilter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => onFilterToggle(f.key)}
              className="draft-filter-btn"
              style={{
                width: "26px",
                height: "26px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "none",
                border: "none",
                cursor: "pointer",
                opacity: isActive ? 1 : 0.3,
                filter: isActive ? "drop-shadow(0 0 5px rgba(16,228,249,0.45))" : "none",
                padding: 0,
                transition: "opacity 0.15s ease, filter 0.15s ease",
              }}
              aria-label={f.label}
            >
              <Image src={f.icon} alt={f.label} width={22} height={22} style={{ objectFit: "contain" }} />
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
      {/* ONBOARDING §4: comutatorul DETAILS (GAME_SETUP §3: nu și în Hard) */}
      {!hideDetails && <button
        type="button"
        onClick={onToggleDetails}
        aria-pressed={details}
        data-coach="draft-details"
        data-draft-details={details ? "on" : "off"}
        className="label"
        style={{
          background: details ? "color-mix(in srgb, var(--primary) 14%, transparent)" : "none",
          border: `1px solid ${details ? "var(--primary)" : "var(--border-default)"}`,
          color: details ? "var(--primary)" : "var(--text-secondary)",
          cursor: "pointer",
          padding: "5px 10px",
          fontSize: 11,
        }}
      >
        DETAILS {details ? "▾" : "▸"}
      </button>}
      {/* Search */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: "7px",
        background: "var(--bg-elevated)",
        border: "1px solid var(--border-default)",
        padding: "5px 10px",
        width: "172px",
      }}>
        <Image src="/svg/search.svg" alt="search" width={13} height={13} style={{ opacity: 0.45, flexShrink: 0 }} />
        <input
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="SEARCH"
          className="body-small"
          style={{
            background: "transparent",
            border: "none",
            outline: "none",
            width: "100%",
            color: "var(--text-primary)",
            fontFamily: '"Spiegel", sans-serif',
          }}
        />
      </div>
      </div>
    </div>
  );
}
