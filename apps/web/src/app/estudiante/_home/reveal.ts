/**
 * Asks the evidence of the student home to show itself after a navigation
 * that did not come from the matrix (the command palette, M6-07): beside the
 * matrix it gets the focus; on a phone its bottom sheet opens.
 */

export const REVEAL_EVIDENCE_EVENT = "home:reveal-evidence";

let revealOnRender = false;

/** `sameSelection`: the page will not change, so reveal right away. */
export function requestEvidenceReveal(sameSelection: boolean): void {
  if (sameSelection) window.dispatchEvent(new Event(REVEAL_EVIDENCE_EVENT));
  else revealOnRender = true;
}

/** True once after a request made before the new render. */
export function takeEvidenceReveal(): boolean {
  const pending = revealOnRender;
  revealOnRender = false;
  return pending;
}
