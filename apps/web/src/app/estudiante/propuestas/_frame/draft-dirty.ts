"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the draft editor holds changes it has not saved yet (M6-11). The
 * frame's «Guardar como versión» reads it: a version freezes the saved
 * draft, so it waits until the editor's changes are stored.
 */

let dirty = false;
const listeners = new Set<() => void>();

export function setDraftDirty(value: boolean): void {
  if (dirty === value) return;
  dirty = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDraftDirty(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => dirty,
    () => false,
  );
}
