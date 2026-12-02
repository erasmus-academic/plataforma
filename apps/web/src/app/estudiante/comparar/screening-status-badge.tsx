import type {
  CompatibilityStatus,
  DestinationScreeningStatus,
} from "@ea/engine";

function IndicatorIcon({
  kind,
}: {
  kind: "check" | "warning" | "pending" | "blocked";
}) {
  switch (kind) {
    case "check":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <circle cx="8" cy="8" r="6.5" />
          <path d="M5.2 8.2 7.1 10l3.7-3.8" />
        </svg>
      );
    case "warning":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M8 2.2 14 13H2L8 2.2Z" />
          <path d="M8 6.2v3.2" />
          <circle cx="8" cy="11.2" r="0.6" fill="currentColor" />
        </svg>
      );
    case "blocked":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="8" cy="8" r="6.5" />
          <path d="m5.5 5.5 5 5m0-5-5 5" />
        </svg>
      );
    case "pending":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="8" cy="8" r="6.5" strokeDasharray="3 2" />
          <path d="M8 4.8V8l2.2 1.4" />
        </svg>
      );
  }
}

export function ScreeningStatusBadge({
  status,
  label,
}: {
  status: DestinationScreeningStatus;
  label: string;
}) {
  const iconKind =
    status === "disponible"
      ? "check"
      : status === "sin_candidatas_por_norma"
        ? "blocked"
        : status === "con_datos_por_confirmar"
          ? "warning"
          : "pending";
  const styleClass =
    status === "disponible"
      ? "border-foreground/30 bg-background text-foreground"
      : status === "sin_candidatas_por_norma"
        ? "border-destructive/50 bg-destructive/10 text-destructive"
        : status === "con_datos_por_confirmar"
          ? "border-foreground/40 bg-muted text-foreground"
          : "border-dashed border-foreground/30 bg-muted/50 text-muted-foreground";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium ${styleClass}`}
    >
      <IndicatorIcon kind={iconKind} />
      <span>{label}</span>
    </span>
  );
}

export function CompatibilityBadge({
  status,
  label,
}: {
  status: CompatibilityStatus;
  label: string;
}) {
  const iconKind =
    status === "compatible"
      ? "check"
      : status === "no_compatible"
        ? "blocked"
        : status === "desconocido"
          ? "warning"
          : "pending";
  const styleClass =
    status === "compatible"
      ? "border-foreground/30 bg-background text-foreground"
      : status === "no_compatible"
        ? "border-destructive/50 bg-destructive/10 text-destructive"
        : "border-dashed border-foreground/30 bg-muted/50 text-foreground";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium ${styleClass}`}
    >
      <IndicatorIcon kind={iconKind} />
      <span>{label}</span>
    </span>
  );
}
