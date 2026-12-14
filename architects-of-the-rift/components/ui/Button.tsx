type ButtonVariant = "main" | "menu" | "secondary" | "text";

type ButtonProps = {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  type?: "button" | "submit" | "reset";
  className?: string;
  disabled?: boolean;
  /**
   * INTERNATIONALS §1: acțiune lungă în curs. Eticheta e înlocuită de spinner (`.spinner`), dar rămâne în layout
   * (invizibilă), deci butonul își păstrează dimensiunea; butonul e `disabled` și are `aria-busy`.
   */
  loading?: boolean;
  /** ONBOARDING §3: ancora unui tip (`data-coach`), căutată de CoachMarks. */
  "data-coach"?: string;
};

/** Spinner-ul unui buton în loading, centrat peste eticheta ascunsă. Pe fundalul `--primary`, arcul e negru. */
export function ButtonSpinner({ onPrimary = false }: { onPrimary?: boolean }) {
  return (
    <span
      className="spinner"
      aria-hidden
      style={{
        position: "absolute",
        top: "50%",
        left: "50%",
        width: 20,
        height: 20,
        margin: -10,
        ...(onPrimary ? { borderColor: "rgba(0, 0, 0, 0.2)", borderTopColor: "#000" } : {}),
      }}
    />
  );
}

/** Eticheta, ascunsă cât rulează acțiunea (display: contents: layout-ul copiilor rămâne neschimbat). */
export function ButtonLabel({ hidden, children }: { hidden: boolean; children: React.ReactNode }) {
  return <span style={{ display: "contents", visibility: hidden ? "hidden" : undefined }}>{children}</span>;
}

/** Butonul are deja o poziție (ex. `absolute`): spinner-ul se raportează la el; altfel primește `relative`. */
const HAS_POSITION = /(^|\s)(absolute|fixed|sticky|relative)(\s|$)/;

export default function Button({
  children,
  onClick,
  variant = "main",
  type = "button",
  className = "",
  disabled = false,
  loading = false,
  "data-coach": coach,
}: ButtonProps) {
  // În loading, butonul nu se estompează (spinner-ul trebuie să se vadă).
  const baseClasses = `rounded-[12px] px-[16px] py-[12px] transition-all duration-150 uppercase ${
    loading ? "cursor-wait" : "disabled:cursor-not-allowed disabled:opacity-40"
  }`;

  const typographyClasses = "label";

  const variantClasses: Record<ButtonVariant, string> = {
    main: `
      inline-flex items-center justify-center gap-[12px]
      bg-[var(--primary)]
      text-black
      hover:brightness-110
      active:brightness-90
      disabled:hover:brightness-100
      disabled:active:brightness-100
    `,

    menu: `
      flex w-[200px] items-center gap-[12px]
      bg-[var(--primary)]
      text-black text-left
      hover:brightness-110
      active:brightness-90
      disabled:hover:brightness-100
      disabled:active:brightness-100
    `,

    secondary: `
      inline-flex items-center justify-center gap-[12px]
      bg-[var(--bg-elevated)]
      text-[var(--text-primary)]
      hover:bg-[#232636]
      active:bg-[#2B2F42]
      disabled:hover:bg-[var(--bg-elevated)]
      disabled:active:bg-[var(--bg-elevated)]
    `,

    text: `
      inline-flex items-center gap-[12px]
      bg-transparent
      text-[var(--primary)]
      hover:text-[var(--text-highlight)]
      active:opacity-80
      disabled:hover:text-[var(--primary)]
      disabled:active:opacity-100
    `,
  };

  const positionClass = loading && !HAS_POSITION.test(className) ? "relative" : "";

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-coach={coach}
      className={`${baseClasses} ${typographyClasses} ${variantClasses[variant]} ${positionClass} ${className}`}
    >
      <ButtonLabel hidden={loading}>{children}</ButtonLabel>
      {loading && <ButtonSpinner onPrimary={variant === "main" || variant === "menu"} />}
    </button>
  );
}
