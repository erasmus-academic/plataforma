"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "../../../../components/ui/button";
import { useDraftDirty } from "./draft-dirty";

/**
 * «Guardar como versión» in the frame of «Mis propuestas» (M6-11, block 1):
 * freezes the saved draft as a new immutable version (I2-10), idempotently.
 * It waits for the editor's unsaved changes, and has nothing to do when the
 * draft has not changed since the last version.
 */
export function SaveVersionButton({
  draftId,
  unchangedSince,
}: {
  draftId: string;
  /** The last version, when the draft has not changed since it. */
  unchangedSince: number | null;
}) {
  const t = useTranslations("StudentProposalFrame");
  const router = useRouter();
  const dirty = useDraftDirty();
  const key = useRef<string | null>(null);
  const [state, setState] = useState<
    { kind: "idle" | "pending" | "error" } | { kind: "saved"; number: number }
  >({ kind: "idle" });

  async function save() {
    setState({ kind: "pending" });
    key.current ??= crypto.randomUUID();
    try {
      const response = await fetch("/api/estudiante/propuestas/versiones", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ draftId, idempotencyKey: key.current }),
      });
      const result = (await response.json().catch(() => null)) as {
        version?: { versionNumber?: number };
      } | null;
      const number = result?.version?.versionNumber;
      if (!response.ok || typeof number !== "number") {
        setState({ kind: "error" });
        return;
      }
      key.current = null;
      setState({ kind: "saved", number });
      router.refresh();
    } catch {
      setState({ kind: "error" });
    }
  }

  const reason = dirty
    ? t("saveDirty")
    : unchangedSince !== null
      ? t("saveNothing", { number: unchangedSince })
      : null;
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        onClick={save}
        disabled={state.kind === "pending" || reason !== null}
        aria-busy={state.kind === "pending"}
        aria-describedby={reason ? "save-version-reason" : undefined}
        className="min-h-10 rounded-[9px] px-4"
      >
        {state.kind === "pending" ? t("saving") : t("saveVersion")}
      </Button>
      <p role="status" className="text-xs text-pretty text-ink-2 empty:hidden">
        {state.kind === "saved"
          ? t("saved", { number: state.number })
          : state.kind === "error"
            ? t("saveError")
            : null}
      </p>
      {reason ? (
        <p
          id="save-version-reason"
          className="text-xs text-pretty text-muted-foreground"
        >
          {reason}
        </p>
      ) : null}
    </div>
  );
}
