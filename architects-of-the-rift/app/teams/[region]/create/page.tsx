"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useParams, useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import SetupLayout from "@/components/ui/SetupLayout";
import TeamLogo from "@/components/ui/TeamLogo";
import useSetupChoices from "@/app/hooks/useSetupChoices";
import { CUSTOM_TEAM_ID, CUSTOM_TEAM_LOGO } from "@/app/data/teamRegistry";
import { isLeagueRegion } from "@/app/data/regions";
import {
  CUSTOM_TEAM_PALETTE,
  DEFAULT_CUSTOM_TEAM_FORM,
  NAME_MAX,
  normalizeAbbreviation,
  parseCustomTeamForm,
  readCustomTeamFormRaw,
  subscribeCustomTeamSetup,
  validateCustomTeamForm,
  writeCustomTeamForm,
  type CustomTeamForm,
} from "@/app/utils/customTeamSetup";
import { LOGO_ACCEPT, processLogoFile, readSetupLogo, writeSetupLogo } from "@/app/utils/customTeamLogo";

// GAME_SETUP §6.1 — formularul echipei create, după alegerea regiunii: nume, abreviere, culoare, logo, cu preview
// live. Valorile stau în sessionStorage (Back le păstrează); logo-ul trece în `rift-custom-team-logo` la READY.

const fieldLabel = { color: "var(--text-muted)", letterSpacing: "0.12em" } as const;

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-[6px]">
      <span className="label" style={fieldLabel}>
        {label}
      </span>
      {children}
      <span className="body-small" style={{ color: error ? "var(--danger)" : "var(--text-muted)", minHeight: 20 }}>
        {error ?? hint ?? ""}
      </span>
    </label>
  );
}

const inputStyle: React.CSSProperties = {
  background: "var(--bg-elevated)",
  border: "1px solid var(--border-default)",
  borderRadius: 10,
  padding: "10px 14px",
  color: "var(--text-primary)",
  fontFamily: '"Spiegel", sans-serif',
  fontSize: 16,
  outline: "none",
};

export default function CreateTeamPage() {
  const router = useRouter();
  const params = useParams<{ region: string }>();
  const region = (params.region ?? "").toLowerCase();
  useSetupChoices(); // GAME_SETUP §1: fără setări → /new-game

  const rawForm = useSyncExternalStore(subscribeCustomTeamSetup, readCustomTeamFormRaw, () => null);
  const form = useMemo<CustomTeamForm>(() => parseCustomTeamForm(rawForm) ?? DEFAULT_CUSTOM_TEAM_FORM, [rawForm]);
  const logo = useSyncExternalStore(subscribeCustomTeamSetup, readSetupLogo, () => null);
  const [touched, setTouched] = useState<{ name?: boolean; abbreviation?: boolean }>({});
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const errors = validateCustomTeamForm(form);
  const valid = !errors.name && !errors.abbreviation && isLeagueRegion(region);
  const update = (next: Partial<CustomTeamForm>) => writeCustomTeamForm({ ...form, ...next });
  const customColor = !CUSTOM_TEAM_PALETTE.some((entry) => entry.toLowerCase() === form.color.toLowerCase());

  const handleLogo = async (file: File | undefined) => {
    if (!file) return;
    setLogoBusy(true);
    setLogoError(null);
    try {
      writeSetupLogo(await processLogoFile(file));
    } catch (error) {
      writeSetupLogo(null);
      setLogoError(`${error instanceof Error ? error.message : "The image could not be read."} Your team will use its badge.`);
    } finally {
      setLogoBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const handleContinue = () => {
    setTouched({ name: true, abbreviation: true });
    if (!valid) return;
    writeCustomTeamForm({ ...form, name: form.name.trim() });
    router.push(`/teams/${region}/${CUSTOM_TEAM_ID}/draft`);
  };

  const preview = { logo: CUSTOM_TEAM_LOGO, name: form.name.trim() || "Your Team", abbreviation: form.abbreviation || "—", color: form.color, customLogo: logo };

  return (
    <SetupLayout onBack={() => router.push("/select-region")} subtitle={<>{region.toUpperCase()} Region</>} title="Create Your Team">
      <div className="mx-auto flex w-full max-w-[880px] gap-[40px]" data-create-team>
        <div className="flex flex-1 flex-col gap-[8px]">
          <Field label="Name" error={touched.name ? errors.name : undefined} hint={`${form.name.trim().length}/${NAME_MAX}`}>
            <input
              value={form.name}
              maxLength={NAME_MAX}
              onChange={(event) => update({ name: event.target.value })}
              onBlur={() => setTouched((current) => ({ ...current, name: true }))}
              placeholder="Team name"
              style={inputStyle}
              data-field="name"
            />
          </Field>
          <Field label="Abbreviation" error={touched.abbreviation ? errors.abbreviation : undefined} hint="2–4 letters or digits">
            <input
              value={form.abbreviation}
              onChange={(event) => update({ abbreviation: normalizeAbbreviation(event.target.value) })}
              onBlur={() => setTouched((current) => ({ ...current, abbreviation: true }))}
              placeholder="ABC"
              style={{ ...inputStyle, width: 140, textTransform: "uppercase", letterSpacing: "0.08em" }}
              data-field="abbreviation"
            />
          </Field>
          <div className="flex flex-col gap-[6px]">
            <span className="label" style={fieldLabel}>
              Color
            </span>
            <div className="flex flex-wrap items-center gap-[8px]" role="radiogroup" aria-label="Team color">
              {CUSTOM_TEAM_PALETTE.map((entry) => {
                const selected = entry.toLowerCase() === form.color.toLowerCase();
                return (
                  <button
                    key={entry}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={entry}
                    onClick={() => update({ color: entry })}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      background: entry,
                      border: selected ? "2px solid var(--text-primary)" : "1px solid var(--border-default)",
                      boxShadow: selected ? "0 0 0 2px var(--bg-main), 0 0 0 4px var(--primary)" : "none",
                    }}
                  />
                );
              })}
              <label
                className="label flex cursor-pointer items-center gap-[6px] rounded-[8px] px-[10px]"
                style={{ height: 32, border: `1px solid ${customColor ? "var(--primary)" : "var(--border-default)"}`, color: "var(--text-secondary)" }}
              >
                <input
                  type="color"
                  value={form.color}
                  onChange={(event) => update({ color: event.target.value })}
                  style={{ width: 20, height: 20, border: "none", padding: 0, background: "none" }}
                  aria-label="Any color"
                />
                Any
              </label>
            </div>
            <span className="body-small" style={{ color: "var(--text-muted)", minHeight: 20 }}>
              Used for the badge and your team&apos;s accent.
            </span>
          </div>
          <div className="flex flex-col gap-[6px]">
            <span className="label" style={fieldLabel}>
              Logo
            </span>
            <div className="flex items-center gap-[12px]">
              <input ref={fileInput} type="file" accept={LOGO_ACCEPT} hidden onChange={(event) => void handleLogo(event.target.files?.[0])} data-field="logo" />
              <Button variant="secondary" onClick={() => fileInput.current?.click()} loading={logoBusy}>
                {logo ? "CHANGE LOGO" : "UPLOAD LOGO"}
              </Button>
              {logo && (
                <Button variant="text" onClick={() => writeSetupLogo(null)}>
                  REMOVE
                </Button>
              )}
            </div>
            <span className="body-small" style={{ color: logoError ? "var(--danger)" : "var(--text-muted)", minHeight: 20 }} data-logo-message>
              {logoError ?? "PNG, JPG, WebP or SVG, up to 5 MB. Without a logo, your team uses a badge."}
            </span>
          </div>
        </div>

        {/* Preview live al cardului de echipă */}
        <div className="flex w-[260px] shrink-0 flex-col gap-[8px]">
          <span className="label" style={fieldLabel}>
            Preview
          </span>
          <div className="flex flex-col items-center rounded-[16px] p-[24px]" style={{ background: "var(--bg-elevated)", borderTop: `3px solid ${form.color}` }} data-team-preview>
            <div className="flex h-[96px] w-full items-center justify-center">
              <TeamLogo team={preview} size={88} />
            </div>
            <div className="mt-[8px] w-full border-t border-[var(--divider)]" />
            <p className="h3 mt-[16px] text-center leading-tight text-[var(--text-primary)]" style={{ wordBreak: "break-word" }}>
              {preview.name}
            </p>
            <p className="body-small mt-[4px] text-[var(--text-secondary)]">
              {preview.abbreviation} · {region.toUpperCase()}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-[32px] flex flex-col items-center gap-[8px]">
        <Button onClick={handleContinue} disabled={touched.name && touched.abbreviation && !valid} className="w-[200px]">
          CONTINUE
        </Button>
        <p className="body-small" style={{ color: "var(--text-muted)" }}>
          Your team joins the {region.toUpperCase()} as an extra team.
        </p>
      </div>
    </SetupLayout>
  );
}
