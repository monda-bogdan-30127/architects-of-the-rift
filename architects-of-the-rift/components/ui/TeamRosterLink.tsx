"use client";

import Link from "next/link";

// ROSTERS_SCOUTING §1 — un logo (sau un rând) de echipă duce la pagina Rosters, cu echipa selectată în URL.
export const rostersHref = (slug: string) => `/gameplay-dashboard/rosters?team=${encodeURIComponent(slug)}`;

export default function TeamRosterLink({
  slug,
  title,
  className,
  style,
  children,
}: {
  slug: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  return (
    <Link href={rostersHref(slug)} title={title ?? "Open roster"} className={className} style={{ color: "inherit", textDecoration: "none", ...style }}>
      {children}
    </Link>
  );
}
