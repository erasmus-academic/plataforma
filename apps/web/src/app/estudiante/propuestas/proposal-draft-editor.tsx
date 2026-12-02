"use client";

import type {
  MobilityPeriod,
  ProposalBlock,
  ProposalBlockItem,
  ProposalBlockStatus,
  ProposalDoubt,
} from "@ea/mobility";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useRef, useState } from "react";
import {
  FormErrorSummary,
  type FormErrors,
} from "../../../components/form-error";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../../components/ui/alert";
import { Button } from "../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../components/ui/card";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { BlockStatusBadge } from "../analisis/status-badge";
import {
  BLOCK_STATUS_OPTIONS,
  PERIOD_OPTIONS,
  SELECT_CLASS,
  safeSourceHref,
} from "./proposal-ui";

export type EditableDraft = {
  id: string;
  title: string;
  academicYear: string | null;
  period: MobilityPeriod;
  revision: number;
  blocks: ProposalBlock[];
  doubts: ProposalDoubt[];
};

const TEXTAREA_CLASS =
  "flex min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-base placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

type DraftFields = {
  title: string;
  academicYear: string;
  period: MobilityPeriod;
  blocks: ProposalBlock[];
  doubts: ProposalDoubt[];
};

function toPayload(fields: DraftFields) {
  return {
    title: fields.title,
    academicYear: fields.academicYear.trim() || null,
    period: fields.period,
    blocks: fields.blocks.map((block) => ({
      ...block,
      notes: block.notes?.trim() ? block.notes : null,
    })),
    doubts: fields.doubts,
  };
}

function CourseList({
  heading,
  items,
}: {
  heading: string;
  items: readonly ProposalBlockItem[];
}) {
  const t = useTranslations("StudentProposals");
  return (
    <div className="space-y-2 rounded-md border p-3">
      <h4 className="text-sm font-semibold">{heading}</h4>
      <ul className="space-y-2 text-sm">
        {items.map((item) => {
          const href = safeSourceHref(item.sourceUrl);
          const name = `${item.code} · ${item.title}`;
          return (
            <li key={item.editionId ?? name} className="space-y-0.5">
              <div className="font-medium">{name}</div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>
                  {t("courseCredits", {
                    amount: item.creditsValue,
                    system: item.creditsSystem,
                  })}
                </span>
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                    aria-label={t("originalGuideLinkNamed", { course: name })}
                  >
                    {t("originalGuideLink")}
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ProposalDraftEditor({
  draft,
  originOptions,
  destinationOptions,
}: {
  draft: EditableDraft;
  originOptions: readonly ProposalBlockItem[];
  destinationOptions: readonly ProposalBlockItem[];
}) {
  const router = useRouter();
  const t = useTranslations("StudentProposals");

  const [title, setTitle] = useState(draft.title);
  const [academicYear, setAcademicYear] = useState(draft.academicYear ?? "");
  const [period, setPeriod] = useState<MobilityPeriod>(draft.period);
  const [blocks, setBlocks] = useState<ProposalBlock[]>(draft.blocks);
  const [doubts, setDoubts] = useState<ProposalDoubt[]>(draft.doubts);
  const [revision, setRevision] = useState(draft.revision);
  const [savedJson, setSavedJson] = useState(() =>
    JSON.stringify(
      toPayload({
        title: draft.title,
        academicYear: draft.academicYear ?? "",
        period: draft.period,
        blocks: draft.blocks,
        doubts: draft.doubts,
      }),
    ),
  );

  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FormErrors | null>(null);
  const [conflictRevision, setConflictRevision] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  // Highest revision this editor knows to be stored. After a conflict the
  // student asks for a reload: once the refreshed server props carry a newer
  // revision, the form is reset to them (React "adjust state on prop change").
  const [knownRevision, setKnownRevision] = useState(draft.revision);
  const [reloadRequested, setReloadRequested] = useState(false);
  if (reloadRequested && draft.revision > knownRevision) {
    setReloadRequested(false);
    setKnownRevision(draft.revision);
    setTitle(draft.title);
    setAcademicYear(draft.academicYear ?? "");
    setPeriod(draft.period);
    setBlocks(draft.blocks);
    setDoubts(draft.doubts);
    setRevision(draft.revision);
    setSavedJson(
      JSON.stringify(
        toPayload({
          title: draft.title,
          academicYear: draft.academicYear ?? "",
          period: draft.period,
          blocks: draft.blocks,
          doubts: draft.doubts,
        }),
      ),
    );
    setConflictRevision(null);
    setErrors(null);
    setStatusMessage("");
  }

  const [savingVersion, setSavingVersion] = useState(false);
  const [versionError, setVersionError] = useState<string | null>(null);
  const versionKey = useRef<string | null>(null);

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [newOrigin, setNewOrigin] = useState("");
  const [newDestination, setNewDestination] = useState("");
  const [newStatus, setNewStatus] =
    useState<ProposalBlockStatus>("sin_evaluar");
  const [newDoubt, setNewDoubt] = useState("");

  const payload = toPayload({ title, academicYear, period, blocks, doubts });
  const dirty = JSON.stringify(payload) !== savedJson;
  const busy = saving || savingVersion || deleting;

  function updateBlock(id: string, change: Partial<ProposalBlock>) {
    setBlocks((current) =>
      current.map((block) =>
        block.id === id ? { ...block, ...change } : block,
      ),
    );
  }

  function removeBlock(id: string) {
    setBlocks((current) => current.filter((block) => block.id !== id));
    setDoubts((current) =>
      current.map((doubt) =>
        doubt.blockId === id ? { ...doubt, blockId: null } : doubt,
      ),
    );
  }

  function addBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const origin = originOptions.find((item) => item.editionId === newOrigin);
    const destination = destinationOptions.find(
      (item) => item.editionId === newDestination,
    );
    if (!origin || !destination) return;
    setBlocks((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        status: newStatus,
        originItems: [origin],
        destinationItems: [destination],
        analysisId: null,
        ruleIds: [],
        citations: [],
        notes: null,
      },
    ]);
    setNewOrigin("");
    setNewDestination("");
    setNewStatus("sin_evaluar");
  }

  function addDoubt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = newDoubt.trim();
    if (!text) return;
    setDoubts((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        text,
        resolved: false,
        blockId: null,
        sourceUrl: null,
      },
    ]);
    setNewDoubt("");
  }

  function errorFor(code: string | undefined): FormErrors {
    switch (code) {
      case "invalid":
        return { summary: t("errorInvalid") };
      case "reference":
        return { summary: t("errorReference") };
      case "forbidden":
        return { summary: t("errorForbidden") };
      case "context_required":
        return { summary: t("errorContextRequired") };
      default:
        return { summary: t("errorGeneric") };
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setErrors(null);
    setStatusMessage("");
    const body = { ...payload, expectedRevision: revision };
    try {
      const response = await fetch(
        `/api/estudiante/propuestas/borradores/${draft.id}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const result = (await response.json().catch(() => null)) as {
        draft?: { revision?: number };
        error?: string;
        currentRevision?: number;
      } | null;

      if (response.status === 409 && result?.error === "conflict") {
        setConflictRevision(result.currentRevision ?? revision + 1);
        return;
      }
      if (!response.ok || typeof result?.draft?.revision !== "number") {
        setErrors(errorFor(result?.error));
        return;
      }
      const nextRevision = result.draft.revision;
      setRevision(nextRevision);
      setKnownRevision(nextRevision);
      setSavedJson(JSON.stringify(payload));
      setConflictRevision(null);
      setStatusMessage(t("savedStatus", { revision: nextRevision }));
    } catch {
      setErrors(errorFor(undefined));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveVersion() {
    if (busy || dirty) return;
    setSavingVersion(true);
    setVersionError(null);
    setStatusMessage("");
    versionKey.current ??= crypto.randomUUID();
    try {
      const response = await fetch("/api/estudiante/propuestas/versiones", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          draftId: draft.id,
          idempotencyKey: versionKey.current,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        version?: { versionNumber?: number };
      } | null;
      if (
        (response.status !== 200 && response.status !== 201) ||
        typeof result?.version?.versionNumber !== "number"
      ) {
        setVersionError(t("versionError"));
        return;
      }
      versionKey.current = null;
      setStatusMessage(
        t("versionSaved", { number: result.version.versionNumber }),
      );
      router.refresh();
    } catch {
      setVersionError(t("versionError"));
    } finally {
      setSavingVersion(false);
    }
  }

  async function handleDelete() {
    if (busy) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(
        `/api/estudiante/propuestas/borradores/${draft.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        setDeleteError(t("deleteError"));
        setDeleting(false);
        return;
      }
      router.push("/estudiante/propuestas");
      router.refresh();
    } catch {
      setDeleteError(t("deleteError"));
      setDeleting(false);
    }
  }

  const blockNumberById = new Map(
    blocks.map((block, index) => [block.id, index + 1]),
  );

  return (
    <div className="space-y-6">
      {conflictRevision !== null ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>{t("conflictTitle")}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{t("conflictBody", { revision: conflictRevision })}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setReloadRequested(true);
                router.refresh();
              }}
            >
              {t("conflictReload")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <form onSubmit={handleSave} className="space-y-6">
        <FormErrorSummary id="proposal-draft-errors" errors={errors} />

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle>{t("detailsHeading")}</CardTitle>
            <span
              data-testid="draft-revision"
              className="rounded border px-2 py-0.5 text-xs font-medium"
            >
              {t("revisionValue", { number: revision })}
            </span>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="draft-title">{t("titleLabel")}</Label>
              <Input
                id="draft-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={200}
                required
                disabled={busy}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="draft-academic-year">
                  {t("academicYearLabel")}
                </Label>
                <Input
                  id="draft-academic-year"
                  value={academicYear}
                  onChange={(event) => setAcademicYear(event.target.value)}
                  pattern="[1-9][0-9]{3}-[0-9]{2}"
                  aria-describedby="draft-academic-year-hint"
                  disabled={busy}
                />
                <p
                  id="draft-academic-year-hint"
                  className="text-xs text-muted-foreground"
                >
                  {t("academicYearHint")}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="draft-period">{t("periodLabel")}</Label>
                <select
                  id="draft-period"
                  value={period}
                  onChange={(event) =>
                    setPeriod(event.target.value as MobilityPeriod)
                  }
                  disabled={busy}
                  className={SELECT_CLASS}
                >
                  {PERIOD_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {t("periodOption", { value })}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </CardContent>
        </Card>

        <section aria-labelledby="draft-blocks-heading" className="space-y-4">
          <h2 id="draft-blocks-heading" className="text-xl font-semibold">
            {t("blocksHeading")}
          </h2>
          {blocks.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("blocksEmpty")}</p>
          ) : (
            blocks.map((block, index) => {
              const number = index + 1;
              return (
                <Card key={block.id}>
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                    <CardTitle as="h3" className="text-lg">
                      {t("blockTitle", { number })}
                    </CardTitle>
                    <BlockStatusBadge
                      status={block.status}
                      label={t("blockStatus", { value: block.status })}
                    />
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      <CourseList
                        heading={t("originCoursesHeading")}
                        items={block.originItems}
                      />
                      <CourseList
                        heading={t("destinationCoursesHeading")}
                        items={block.destinationItems}
                      />
                    </div>
                    {block.citations.length > 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t("blockCitations", {
                          count: block.citations.length,
                        })}
                      </p>
                    ) : null}
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor={`block-status-${block.id}`}>
                          {t("blockStatusLabel", { number })}
                        </Label>
                        <select
                          id={`block-status-${block.id}`}
                          value={block.status}
                          onChange={(event) =>
                            updateBlock(block.id, {
                              status: event.target.value as ProposalBlockStatus,
                            })
                          }
                          disabled={busy}
                          className={SELECT_CLASS}
                        >
                          {BLOCK_STATUS_OPTIONS.map((value) => (
                            <option key={value} value={value}>
                              {t("blockStatus", { value })}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor={`block-notes-${block.id}`}>
                          {t("blockNotesLabel", { number })}
                        </Label>
                        <textarea
                          id={`block-notes-${block.id}`}
                          value={block.notes ?? ""}
                          onChange={(event) =>
                            updateBlock(block.id, { notes: event.target.value })
                          }
                          maxLength={1000}
                          disabled={busy}
                          className={TEXTAREA_CLASS}
                        />
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => removeBlock(block.id)}
                      disabled={busy}
                    >
                      {t("removeBlock", { number })}
                    </Button>
                  </CardContent>
                </Card>
              );
            })
          )}
        </section>

        <section aria-labelledby="draft-doubts-heading" className="space-y-3">
          <h2 id="draft-doubts-heading" className="text-xl font-semibold">
            {t("doubtsHeading")}
          </h2>
          {doubts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("doubtsEmpty")}</p>
          ) : (
            <ul className="space-y-2">
              {doubts.map((doubt) => {
                const href = safeSourceHref(doubt.sourceUrl);
                const blockNumber = doubt.blockId
                  ? blockNumberById.get(doubt.blockId)
                  : undefined;
                return (
                  <li
                    key={doubt.id}
                    className="space-y-2 rounded-md border p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p>{doubt.text}</p>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium ${
                          doubt.resolved
                            ? "border-foreground/30 bg-background"
                            : "border-dashed border-foreground/40 bg-muted"
                        }`}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 16 16"
                          className="h-3.5 w-3.5 shrink-0"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                        >
                          <circle cx="8" cy="8" r="6.5" />
                          {doubt.resolved ? (
                            <path d="M5.2 8.2 7.1 10l3.7-3.8" />
                          ) : (
                            <path d="M8 4.5v4M8 10.8v.4" />
                          )}
                        </svg>
                        <span>
                          {t("doubtStatus", {
                            resolved: String(doubt.resolved),
                          })}
                        </span>
                      </span>
                    </div>
                    {blockNumber !== undefined ? (
                      <p className="text-xs text-muted-foreground">
                        {t("doubtBlockRef", { number: blockNumber })}
                      </p>
                    ) : null}
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block text-xs underline"
                      >
                        {t("doubtSourceLink")}
                      </a>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          setDoubts((current) =>
                            current.map((item) =>
                              item.id === doubt.id
                                ? { ...item, resolved: !item.resolved }
                                : item,
                            ),
                          )
                        }
                      >
                        {doubt.resolved
                          ? t("markDoubtOpen")
                          : t("markDoubtResolved")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          setDoubts((current) =>
                            current.filter((item) => item.id !== doubt.id),
                          )
                        }
                      >
                        {t("removeDoubt")}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {saving ? t("savingDraft") : t("saveDraft")}
          </Button>
          <p role="status" className="text-sm text-muted-foreground">
            {statusMessage || (dirty ? t("unsavedChanges") : "")}
          </p>
        </div>
      </form>

      <form onSubmit={addDoubt} className="space-y-2">
        <Label htmlFor="new-doubt">{t("addDoubtLabel")}</Label>
        <textarea
          id="new-doubt"
          value={newDoubt}
          onChange={(event) => setNewDoubt(event.target.value)}
          maxLength={1000}
          disabled={busy}
          className={TEXTAREA_CLASS}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={busy || !newDoubt.trim()}
        >
          {t("addDoubtSubmit")}
        </Button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>{t("addBlockHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          {originOptions.length > 0 && destinationOptions.length > 0 ? (
            <form onSubmit={addBlock} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {t("addBlockDescription")}
              </p>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="new-block-origin">
                    {t("addBlockOriginLabel")}
                  </Label>
                  <select
                    id="new-block-origin"
                    value={newOrigin}
                    onChange={(event) => setNewOrigin(event.target.value)}
                    required
                    disabled={busy}
                    className={SELECT_CLASS}
                  >
                    <option value="" disabled>
                      {t("addBlockCoursePlaceholder")}
                    </option>
                    {originOptions.map((item) => (
                      <option key={item.editionId} value={item.editionId ?? ""}>
                        {t("addBlockCourseOption", {
                          code: item.code,
                          title: item.title,
                          amount: item.creditsValue,
                          system: item.creditsSystem,
                        })}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="new-block-destination">
                    {t("addBlockDestinationLabel")}
                  </Label>
                  <select
                    id="new-block-destination"
                    value={newDestination}
                    onChange={(event) => setNewDestination(event.target.value)}
                    required
                    disabled={busy}
                    className={SELECT_CLASS}
                  >
                    <option value="" disabled>
                      {t("addBlockCoursePlaceholder")}
                    </option>
                    {destinationOptions.map((item) => (
                      <option key={item.editionId} value={item.editionId ?? ""}>
                        {t("addBlockCourseOption", {
                          code: item.code,
                          title: item.title,
                          amount: item.creditsValue,
                          system: item.creditsSystem,
                        })}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-block-status">
                  {t("addBlockStatusLabel")}
                </Label>
                <select
                  id="new-block-status"
                  value={newStatus}
                  onChange={(event) =>
                    setNewStatus(event.target.value as ProposalBlockStatus)
                  }
                  disabled={busy}
                  className={SELECT_CLASS}
                >
                  {BLOCK_STATUS_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {t("blockStatus", { value })}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="submit"
                variant="outline"
                disabled={busy || !newOrigin || !newDestination}
              >
                {t("addBlockSubmit")}
              </Button>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("addBlockUnavailable")}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("saveVersionHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("saveVersionDescription")}
          </p>
          {dirty ? (
            <p id="save-version-needs-save" className="text-sm">
              {t("saveVersionNeedsSave")}
            </p>
          ) : null}
          <Button
            type="button"
            onClick={handleSaveVersion}
            disabled={busy || dirty}
            aria-describedby={dirty ? "save-version-needs-save" : undefined}
          >
            {savingVersion ? t("savingVersion") : t("saveVersion")}
          </Button>
          {versionError ? (
            <p role="alert" className="text-sm text-destructive">
              {versionError}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("deleteHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("deleteDescription")}
          </p>
          {confirmingDelete ? (
            <div className="space-y-3 rounded-md border border-destructive p-3">
              <p className="text-sm font-medium">
                {t("deleteConfirmQuestion")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  onClick={handleDelete}
                  disabled={busy}
                >
                  {deleting ? t("deleting") : t("deleteConfirm")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={deleting}
                >
                  {t("deleteCancel")}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmingDelete(true)}
              disabled={busy}
            >
              {t("deleteDraft")}
            </Button>
          )}
          {deleteError ? (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
