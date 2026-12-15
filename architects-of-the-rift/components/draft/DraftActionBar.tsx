// CLEANUP §7 — bara de acțiune a draftului: LOCK IN, DRAFT READY și confirmarea off-role (mutată din page.tsx).

import { ButtonLabel, ButtonSpinner } from "@/components/ui/Button";
import type { DraftStep } from "@/app/draft-engine/draftTypes";

export default function DraftActionBar({
  currentStep, isUserTurn, selectedChampionId, unavailableChampionIds, onLockIn,
  confirmOffRole, offRoleSlots, onCancelOffRole, onReady, readyDisabled, readyLoading,
}: {
  currentStep: DraftStep | null;
  isUserTurn: boolean;
  selectedChampionId: string | null;
  unavailableChampionIds: Set<string>;
  onLockIn: () => void;
  /** DRAFT_PICK_ORDER_SLOTS §3.3: confirmarea pentru campioni pe roluri greșite. */
  confirmOffRole: boolean;
  offRoleSlots: string[];
  onCancelOffRole: () => void;
  onReady: () => void;
  readyDisabled: boolean;
  readyLoading: boolean;
}) {
  return (
    <div style={{
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
      padding: "10px 14px 12px",
      background: "var(--bg-surface)",
      borderTop: "1px solid var(--divider)",
      flexShrink: 0,
    }}>
      {currentStep ? (
        <button
          type="button"
          className="draft-lock-btn"
          data-coach="lock-in"
          onClick={onLockIn}
          disabled={!isUserTurn || !selectedChampionId || (!!selectedChampionId && unavailableChampionIds.has(selectedChampionId))}
        >
          LOCK IN
        </button>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", justifyContent: "center" }}>
          {/* §3.3: confirmare pentru campioni pe roluri greșite (nu blochează). */}
          {confirmOffRole && offRoleSlots.length > 0 && (
            <span className="body-small" style={{ color: "var(--warning)" }}>
              Some champions are off-role ({offRoleSlots.join(", ")}). Continue?
            </span>
          )}
          {confirmOffRole && offRoleSlots.length > 0 && (
            <button
              type="button"
              className="body-small"
              onClick={onCancelOffRole}
              style={{ background: "none", border: "1px solid var(--border-default)", color: "var(--text-secondary)", cursor: "pointer", padding: "6px 12px" }}
            >
              CANCEL
            </button>
          )}
          <button
            type="button"
            className="draft-ready-btn"
            onClick={onReady}
            disabled={readyDisabled || readyLoading}
            aria-busy={readyLoading || undefined}
          >
            <ButtonLabel hidden={readyLoading}>
              {confirmOffRole && offRoleSlots.length > 0 ? "CONTINUE" : "DRAFT READY"}
            </ButtonLabel>
            {readyLoading && <ButtonSpinner />}
          </button>
        </div>
      )}
    </div>
  );
}
