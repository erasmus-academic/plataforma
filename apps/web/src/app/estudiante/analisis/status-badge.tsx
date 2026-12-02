import type { AnalysisBlockStatus, AnalysisStatus } from "@ea/engine";

function StatusIcon({
  kind,
}: {
  kind: "check" | "warning" | "pending" | "refresh" | "error";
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
    case "refresh":
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M13 8a5 5 0 1 1-1.3-3.4" />
          <path d="M13 3.2v2.6h-2.6" />
        </svg>
      );
    case "error":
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

export function BlockStatusBadge({
  status,
  label,
}: {
  status: AnalysisBlockStatus;
  label: string;
}) {
  const iconKind =
    status === "recomendada"
      ? "check"
      : status === "condicional"
        ? "warning"
        : "pending";
  const styleClass =
    status === "recomendada"
      ? "border-foreground/30 bg-background text-foreground"
      : status === "condicional"
        ? "border-foreground/40 bg-muted text-foreground"
        : "border-dashed border-foreground/30 bg-muted/50 text-muted-foreground";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium ${styleClass}`}
    >
      <StatusIcon kind={iconKind} />
      <span>{label}</span>
    </span>
  );
}

export function RunStatusBadge({
  status,
  label,
}: {
  status: AnalysisStatus;
  label: string;
}) {
  const iconKind =
    status === "completed"
      ? "check"
      : status === "needs_review"
        ? "refresh"
        : status === "failed"
          ? "error"
          : "pending";
  const styleClass =
    status === "completed"
      ? "border-foreground/30 bg-background text-foreground"
      : status === "needs_review"
        ? "border-foreground/40 bg-muted text-foreground"
        : status === "failed"
          ? "border-destructive/50 bg-destructive/10 text-destructive"
          : "border-dashed border-foreground/30 bg-muted/50 text-foreground";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium ${styleClass}`}
    >
      <StatusIcon kind={iconKind} />
      <span>{label}</span>
    </span>
  );
}
