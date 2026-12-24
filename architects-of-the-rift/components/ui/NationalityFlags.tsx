import { getCountryName } from "@/app/data/regions";
import "flag-icons/css/flag-icons.min.css";

/** ROSTER_IMPORTS_AND_INFO §2 — steagurile naționalităților (SVG din flag-icons; emoji-urile nu apar pe Windows). */
export default function NationalityFlags({ codes }: { codes: string[] }) {
  const shown = codes.slice(0, 2);
  const rest = codes.length - shown.length;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      {shown.map((code) => (
        <span
          key={code}
          className={`fi fi-${code.toLowerCase()}`}
          title={getCountryName(code)}
          aria-label={getCountryName(code)}
          style={{ width: 20, height: 15, borderRadius: 2, boxShadow: "0 0 0 1px rgba(255,255,255,0.12)" }}
        />
      ))}
      {rest > 0 && (
        <span title={codes.slice(2).map(getCountryName).join(", ")} style={{ fontSize: 10, color: "var(--text-secondary)" }}>
          +{rest}
        </span>
      )}
    </span>
  );
}
