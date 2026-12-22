"use client";

// ONBOARDING §1 — pagina Help: glosarul pe secțiuni (Roster, Draft, Season, Tournaments), cu căutare după nume și o
// ancoră pe fiecare termen (`#spirit`), la care duc linkurile „More in Help” din InfoTip.

import { useEffect, useMemo, useState } from "react";
import DashboardLayout from "@/components/ui/DashboardLayout";
import PageHeader, { getDashboardLabel } from "@/components/ui/PageHeader";
import useBackRedirect from "@/app/hooks/useBrowserBackRedirect";
import { useStoredJson } from "@/app/hooks/useClientStorage";
import { getTeams } from "@/app/data/teamRegistry";
import Button from "@/components/ui/Button";
import { resetTips } from "@/app/utils/onboardingStorage";
import { GLOSSARY, GLOSSARY_SECTIONS, getGlossaryEntry, type GlossaryEntry } from "@/app/data/glossary";

type StoredSave = { region?: string; controlledTeamSlug?: string };

function EntryCard({ entry, highlighted }: { entry: GlossaryEntry; highlighted: boolean }) {
  return (
    <article
      id={entry.id}
      className="flex flex-col gap-[6px] rounded-[12px] bg-[var(--bg-surface)]"
      style={{
        padding: "14px 16px",
        scrollMarginTop: "calc(var(--page-header-h, 120px) + 16px)",
        border: `1px solid ${highlighted ? "var(--text-highlight)" : "transparent"}`,
        transition: "border-color 0.4s ease",
      }}
      data-glossary-entry={entry.id}
    >
      <h3 className="text-[var(--text-primary)]" style={{ fontSize: 16, lineHeight: "22px", fontWeight: 700 }}>
        {entry.term}
      </h3>
      <p className="body-small text-[var(--text-primary)]">{entry.long}</p>
      {entry.where && (
        <p className="body-small text-[var(--text-secondary)]" style={{ fontSize: 12 }}>
          Where: {entry.where}
        </p>
      )}
      {entry.seeAlso && entry.seeAlso.length > 0 && (
        <p className="body-small text-[var(--text-secondary)]" style={{ fontSize: 12 }}>
          See also:{" "}
          {entry.seeAlso.map((id, index) => (
            <span key={id}>
              {index > 0 && ", "}
              <a href={`#${id}`} className="text-[var(--primary)] hover:text-[var(--text-highlight)]">
                {getGlossaryEntry(id)?.term ?? id}
              </a>
            </span>
          ))}
        </p>
      )}
    </article>
  );
}

export default function HelpPage() {
  useBackRedirect("/");
  const save = useStoredJson<StoredSave>("rift-draft-save");
  const controlledTeam = useMemo(() => getTeams().find((team) => team.slug === save?.controlledTeamSlug) ?? null, [save]);
  const [query, setQuery] = useState("");
  const [hash, setHash] = useState("");
  const [tipsReset, setTipsReset] = useState(false);

  // Ancora din URL (`#spirit`): termenul se evidențiază; căutarea se golește ca să fie vizibil.
  useEffect(() => {
    const sync = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      setHash(id);
      if (id) {
        setQuery("");
        requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
      }
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const normalized = query.trim().toLowerCase();
  const visible = normalized ? GLOSSARY.filter((entry) => entry.term.toLowerCase().includes(normalized) || entry.id.includes(normalized)) : GLOSSARY;

  return (
    <DashboardLayout
      region={save?.region ?? controlledTeam?.region ?? "lck"}
      header={<PageHeader label={getDashboardLabel(controlledTeam)} title="Help" subtitle="What every concept in the game means and where it matters." />}
    >
      <div className="flex flex-col gap-[24px]">
        <div className="flex items-center gap-[12px]">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search terms"
            aria-label="Search terms"
            className="body min-w-0 flex-1 rounded-[10px] border bg-[var(--bg-elevated)] text-[var(--text-primary)] outline-none"
            style={{ padding: "10px 14px", borderColor: "var(--border-default)" }}
            data-help-search
          />
          {/* ONBOARDING §3: sfaturile apar din nou, fiecare la următoarea vizită a ecranului lui. */}
          <Button
            variant="secondary"
            onClick={() => {
              resetTips();
              setTipsReset(true);
            }}
            className="shrink-0"
          >
            SHOW TIPS AGAIN
          </Button>
        </div>
        {tipsReset && (
          <p className="body-small text-[var(--text-secondary)]" role="status" data-tips-reset>
            Tips will show again on each screen, starting with the next one you open.
          </p>
        )}
        {visible.length === 0 && <p className="body-small text-[var(--text-secondary)]">No term matches “{query}”.</p>}
        {GLOSSARY_SECTIONS.map((section) => {
          const entries = visible.filter((entry) => entry.section === section.id);
          if (entries.length === 0) return null;
          return (
            <section key={section.id} className="flex flex-col gap-[10px]" data-help-section={section.id}>
              <h2 className="h2 text-[var(--text-primary)]">{section.title}</h2>
              {entries.map((entry) => (
                <EntryCard key={entry.id} entry={entry} highlighted={entry.id === hash} />
              ))}
            </section>
          );
        })}
      </div>
    </DashboardLayout>
  );
}
