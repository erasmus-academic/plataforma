"use client";

import { type KeyboardEvent, type ReactNode, useEffect } from "react";

/**
 * Keyboard of the matrix (ficha, section 5.5): arrows move between cells,
 * Enter opens the evidence of a cell and Escape goes back to the matrix.
 * Cells are plain links, so everything also works without JavaScript.
 */

let focusEvidenceOnRender = false;

const CELL = "[data-cell]";

function focusEvidenceHeading() {
  document.getElementById("evidencia")?.focus();
}

export function MatrixGrid({
  label,
  className,
  minWidth,
  children,
}: {
  label: string;
  className?: string;
  minWidth: number;
  children: ReactNode;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    const cell = (event.target as HTMLElement).closest<HTMLElement>(CELL);
    if (!cell) return;
    if (event.key === "Enter") {
      if (cell.getAttribute("aria-current") === "true") {
        event.preventDefault();
        focusEvidenceHeading();
      } else {
        focusEvidenceOnRender = true;
      }
      return;
    }
    let row = Number(cell.dataset.row);
    let col = Number(cell.dataset.col);
    const lastCol = Number(cell.dataset.cols) - 1;
    if (event.key === "ArrowRight") col += 1;
    else if (event.key === "ArrowLeft") col -= 1;
    else if (event.key === "ArrowDown") row += 1;
    else if (event.key === "ArrowUp") row -= 1;
    else if (event.key === "Home") col = 0;
    else if (event.key === "End") col = lastCol;
    else return;
    const next = event.currentTarget.querySelector<HTMLElement>(
      `${CELL}[data-row="${row}"][data-col="${col}"]`,
    );
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  return (
    <table
      aria-label={label}
      className={className}
      style={{ minWidth }}
      onKeyDown={onKeyDown}
    >
      {children}
    </table>
  );
}

export function EvidenceRegion({
  selection,
  className,
  innerClassName,
  children,
}: {
  /** Changes whenever another cell is selected. */
  selection: string;
  className?: string;
  /** Layout of the content, which fades in again for every selection. */
  innerClassName?: string;
  children: ReactNode;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the selected cell changes
  useEffect(() => {
    if (!focusEvidenceOnRender) return;
    focusEvidenceOnRender = false;
    focusEvidenceHeading();
  }, [selection]);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape") return;
    const cell = document.querySelector<HTMLElement>(
      `${CELL}[aria-current="true"]`,
    );
    if (cell && cell.offsetParent !== null) {
      event.preventDefault();
      cell.focus();
    }
  }

  return (
    <aside
      aria-labelledby="evidencia"
      className={className}
      onKeyDown={onKeyDown}
    >
      <div key={selection} className={`home-fade ${innerClassName ?? ""}`}>
        {children}
      </div>
    </aside>
  );
}
