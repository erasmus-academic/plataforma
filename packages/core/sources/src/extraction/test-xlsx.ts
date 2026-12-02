import { deflateRawSync } from "node:zlib";
import { crc32 } from "./zip-reader.ts";

/**
 * Minimal pure-TypeScript ZIP/OOXML `.xlsx` generator for unit and integration
 * tests (PR-11). Builds valid compressed or stored `.xlsx` workbooks in memory
 * with optional fictitious `docProps/core.xml` authorship metadata,
 * `customXml/`, drawings and hidden sheets so tests never store real university
 * files in the repository.
 */

export type SyntheticZipEntry = {
  path: string;
  content: string | Uint8Array;
  compression?: "deflate" | "store";
  modTime?: number;
  modDate?: number;
};

/** Builds a valid ZIP archive from raw entries (useful for both XLSX and edge-case tests). */
export function buildSyntheticZip(entries: readonly SyntheticZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const rawBytes =
      typeof entry.content === "string"
        ? encoder.encode(entry.content)
        : entry.content;
    const method = entry.compression === "store" ? 0 : 8;
    const payload =
      method === 8
        ? new Uint8Array(deflateRawSync(rawBytes))
        : rawBytes;
    const checksum = crc32(rawBytes);
    const modTime = entry.modTime ?? 0;
    const modDate = entry.modDate ?? 0x5c82;

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.byteLength);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true);
    lfhView.setUint16(4, 20, true); // version needed
    lfhView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lfhView.setUint16(8, method, true);
    lfhView.setUint16(10, modTime, true);
    lfhView.setUint16(12, modDate, true);
    lfhView.setUint32(14, checksum, true);
    lfhView.setUint32(18, payload.byteLength, true);
    lfhView.setUint32(22, rawBytes.byteLength, true);
    lfhView.setUint16(26, nameBytes.byteLength, true);
    lfhView.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, payload);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.byteLength);
    const cdhView = new DataView(cdh.buffer);
    cdhView.setUint32(0, 0x02014b50, true);
    cdhView.setUint16(4, 20, true); // version made by
    cdhView.setUint16(6, 20, true); // version needed
    cdhView.setUint16(8, 0x0800, true); // UTF-8 filename flag
    cdhView.setUint16(10, method, true);
    cdhView.setUint16(12, modTime, true);
    cdhView.setUint16(14, modDate, true);
    cdhView.setUint32(16, checksum, true);
    cdhView.setUint32(20, payload.byteLength, true);
    cdhView.setUint32(24, rawBytes.byteLength, true);
    cdhView.setUint16(28, nameBytes.byteLength, true);
    cdhView.setUint16(30, 0, true); // extra
    cdhView.setUint16(32, 0, true); // comment
    cdhView.setUint16(34, 0, true); // disk start
    cdhView.setUint16(36, 0, true); // internal attrs
    cdhView.setUint32(38, 0, true); // external attrs
    cdhView.setUint32(42, offset, true); // local header offset
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    offset += lfh.byteLength + payload.byteLength;
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const part of centralParts) {
    centralDirSize += part.byteLength;
  }

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralDirSize, true);
  eocdView.setUint32(16, centralDirOffset, true);
  eocdView.setUint16(20, 0, true);

  const totalBytes = centralDirOffset + centralDirSize + eocd.byteLength;
  const archive = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    archive.set(part, cursor);
    cursor += part.byteLength;
  }
  return archive;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export type SyntheticXlsxCellValue =
  | string
  | number
  | boolean
  | null
  | { inline: string }
  | { richText: readonly string[] }
  | { emptyTag: true };

export type SyntheticXlsxRow = {
  rowNumber: number;
  cells: Record<string, SyntheticXlsxCellValue>;
};

export type SyntheticXlsxSheet = {
  name: string;
  state?: "visible" | "hidden" | "veryHidden";
  rows: readonly SyntheticXlsxRow[];
  mergedRanges?: readonly string[];
};

export type SyntheticXlsxCoreProperties = {
  creator?: string;
  lastModifiedBy?: string;
  created?: string;
  modified?: string;
  title?: string;
};

export type SyntheticXlsxInput = {
  sheets: readonly SyntheticXlsxSheet[];
  coreProperties?: SyntheticXlsxCoreProperties;
  extraEntries?: Record<string, string>;
  compression?: "deflate" | "store";
  modTime?: number;
  modDate?: number;
};

/** Builds a minimal, valid OOXML `.xlsx` archive in memory for offline tests. */
export function buildSyntheticXlsx(input: SyntheticXlsxInput): Uint8Array {
  const sharedStrings: string[] = [];
  const sharedStringIndex = new Map<string, number>();
  const richStringXmls: string[] = [];

  const internSharedString = (value: string): number => {
    const existing = sharedStringIndex.get(value);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(value);
    richStringXmls.push(
      `<si><t xml:space="preserve">${escapeXml(value)}</t></si>`,
    );
    sharedStringIndex.set(value, idx);
    return idx;
  };

  const internRichString = (runs: readonly string[]): number => {
    const idx = sharedStrings.length;
    sharedStrings.push(runs.join(""));
    const runXml = runs
      .map((part) => `<r><t xml:space="preserve">${escapeXml(part)}</t></r>`)
      .join("");
    richStringXmls.push(`<si>${runXml}</si>`);
    return idx;
  };

  const entries: SyntheticZipEntry[] = [];
  const compression = input.compression ?? "deflate";
  const modTime = input.modTime ?? 0;
  const modDate = input.modDate ?? 0x5c82;

  const sheetElements: string[] = [];
  const relElements: string[] = [];
  const overrideElements: string[] = [
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`,
    `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>`,
  ];

  for (let i = 0; i < input.sheets.length; i++) {
    const sheet = input.sheets[i] as SyntheticXlsxSheet;
    const sheetIdx = i + 1;
    const relId = `rId${sheetIdx}`;
    const stateAttr =
      sheet.state && sheet.state !== "visible"
        ? ` state="${escapeXml(sheet.state)}"`
        : "";
    sheetElements.push(
      `<sheet name="${escapeXml(sheet.name)}" sheetId="${sheetIdx}" r:id="${relId}"${stateAttr}/>`,
    );
    relElements.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetIdx}.xml"/>`,
    );
    overrideElements.push(
      `<Override PartName="/xl/worksheets/sheet${sheetIdx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );

    const rowXmls: string[] = [];
    for (const row of sheet.rows) {
      const cellXmls: string[] = [];
      for (const [col, rawVal] of Object.entries(row.cells)) {
        const ref = `${col.toUpperCase()}${row.rowNumber}`;
        if (rawVal === null) {
          continue;
        }
        if (typeof rawVal === "object" && "emptyTag" in rawVal) {
          cellXmls.push(`<c r="${ref}"/>`);
        } else if (typeof rawVal === "object" && "inline" in rawVal) {
          cellXmls.push(
            `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(rawVal.inline)}</t></is></c>`,
          );
        } else if (typeof rawVal === "object" && "richText" in rawVal) {
          const idx = internRichString(rawVal.richText);
          cellXmls.push(`<c r="${ref}" t="s"><v>${idx}</v></c>`);
        } else if (typeof rawVal === "number") {
          cellXmls.push(`<c r="${ref}"><v>${String(rawVal)}</v></c>`);
        } else if (typeof rawVal === "boolean") {
          cellXmls.push(
            `<c r="${ref}" t="b"><v>${rawVal ? "1" : "0"}</v></c>`,
          );
        } else {
          const idx = internSharedString(rawVal);
          cellXmls.push(`<c r="${ref}" t="s"><v>${idx}</v></c>`);
        }
      }
      rowXmls.push(`<row r="${row.rowNumber}">${cellXmls.join("")}</row>`);
    }

    const mergeXml =
      sheet.mergedRanges && sheet.mergedRanges.length > 0
        ? `<mergeCells count="${sheet.mergedRanges.length}">${sheet.mergedRanges.map((r) => `<mergeCell ref="${escapeXml(r)}"/>`).join("")}</mergeCells>`
        : "";

    const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXmls.join("")}</sheetData>${mergeXml}</worksheet>`;

    entries.push({
      path: `xl/worksheets/sheet${sheetIdx}.xml`,
      content: worksheetXml,
      compression,
      modTime,
      modDate,
    });
  }

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetElements.join("")}</sheets></workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relElements.join("")}<Relationship Id="rIdSharedStrings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${richStringXmls.length}" uniqueCount="${richStringXmls.length}">${richStringXmls.join("")}</sst>`;

  const rootRels: string[] = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`,
  ];

  if (input.coreProperties) {
    const cp = input.coreProperties;
    const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
  ${cp.title ? `<dc:title>${escapeXml(cp.title)}</dc:title>` : ""}
  ${cp.creator ? `<dc:creator>${escapeXml(cp.creator)}</dc:creator>` : ""}
  ${cp.lastModifiedBy ? `<cp:lastModifiedBy>${escapeXml(cp.lastModifiedBy)}</cp:lastModifiedBy>` : ""}
  ${cp.created ? `<dcterms:created>${escapeXml(cp.created)}</dcterms:created>` : ""}
  ${cp.modified ? `<dcterms:modified>${escapeXml(cp.modified)}</dcterms:modified>` : ""}
</cp:coreProperties>`;
    entries.push({
      path: "docProps/core.xml",
      content: coreXml,
      compression,
      modTime,
      modDate,
    });
    rootRels.push(
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>`,
    );
    overrideElements.push(
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`,
    );
  }

  for (const [extraPath, extraContent] of Object.entries(
    input.extraEntries ?? {},
  )) {
    entries.push({
      path: extraPath,
      content: extraContent,
      compression,
      modTime,
      modDate,
    });
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrideElements.join("")}</Types>`;

  const packageRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rootRels.join("")}</Relationships>`;

  entries.unshift(
    {
      path: "[Content_Types].xml",
      content: contentTypesXml,
      compression,
      modTime,
      modDate,
    },
    {
      path: "_rels/.rels",
      content: packageRelsXml,
      compression,
      modTime,
      modDate,
    },
    {
      path: "xl/workbook.xml",
      content: workbookXml,
      compression,
      modTime,
      modDate,
    },
    {
      path: "xl/_rels/workbook.xml.rels",
      content: workbookRelsXml,
      compression,
      modTime,
      modDate,
    },
    {
      path: "xl/sharedStrings.xml",
      content: sharedStringsXml,
      compression,
      modTime,
      modDate,
    },
  );

  return buildSyntheticZip(entries);
}
