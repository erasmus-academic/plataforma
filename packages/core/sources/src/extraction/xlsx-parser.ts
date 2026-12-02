import { normalizeLine } from "./text.ts";
import type {
  ConnectorExtractionProfile,
  StructuredDocument,
  StructuredSection,
} from "./types.ts";
import { readXlsxWorkbook } from "./xlsx-reader.ts";

/**
 * Parses an XLSX workbook into a `StructuredDocument` using strict sheet and
 * column allowlists while counting stripped `docProps/core.xml`, `customXml/`,
 * drawings and external relationship entries in `droppedMetadataCount`.
 */
export function parseXlsxDocument(
  bytes: Uint8Array,
  profile: ConnectorExtractionProfile,
): StructuredDocument {
  const workbook = readXlsxWorkbook(bytes, {
    allowedSheets: profile.xlsx?.allowedSheets,
    allowedColumns: profile.xlsx?.allowedColumns,
  });

  const sections: StructuredSection[] = [];

  for (const sheet of workbook.sheets) {
    for (const row of sheet.rows) {
      const orderedCells = [...row.cells.values()].sort(
        (a, b) => a.columnIndex - b.columnIndex,
      );
      const formattedParts: string[] = [];
      let firstCol: string | null = null;
      let lastCol: string | null = null;

      for (const cell of orderedCells) {
        const cleaned = normalizeLine(cell.value);
        if (!cleaned) continue;
        if (!firstCol) firstCol = cell.column;
        lastCol = cell.column;
        formattedParts.push(`${cell.column}: ${cleaned}`);
      }

      if (formattedParts.length === 0 || !firstCol || !lastCol) continue;

      const line = formattedParts.join(" | ");
      const range =
        firstCol === lastCol
          ? `${sheet.name}!${firstCol}${row.rowNumber}`
          : `${sheet.name}!${firstCol}${row.rowNumber}:${lastCol}${row.rowNumber}`;

      sections.push({
        id: `${sheet.name}:row-${row.rowNumber}`,
        heading: sheet.name,
        path: [sheet.name],
        page: null,
        selector: range,
        lines: [line],
        text: line,
        pairs: [],
      });
    }
  }

  return {
    format: "xlsx",
    pages: [],
    sections,
    droppedMetadataCount: workbook.strippedPiiMetadataEntries.length,
    droppedPiiSectionsCount: 0,
    droppedPiiTableColumnsCount: 0,
  };
}
