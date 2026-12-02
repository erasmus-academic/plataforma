import { describe, expect, it } from "vitest";
import { buildSyntheticXlsx, buildSyntheticZip } from "./test-xlsx.ts";
import {
  columnLettersToIndex,
  indexToColumnLetters,
  parseCellReference,
  readXlsxWorkbook,
  XlsxReadError,
} from "./xlsx-reader.ts";
import { ZipReadError } from "./zip-reader.ts";

describe("pure deterministic ZIP/OOXML XLSX reader (FU-11)", () => {
  it("converts Excel column letters, indices and cell references accurately", () => {
    expect(columnLettersToIndex("A")).toBe(0);
    expect(columnLettersToIndex("K")).toBe(10);
    expect(columnLettersToIndex("Z")).toBe(25);
    expect(columnLettersToIndex("AA")).toBe(26);
    expect(indexToColumnLetters(0)).toBe("A");
    expect(indexToColumnLetters(10)).toBe("K");
    expect(indexToColumnLetters(26)).toBe("AA");
    expect(parseCellReference("G26")).toEqual({
      column: "G",
      columnIndex: 6,
      rowNumber: 26,
    });
    expect(parseCellReference("invalid")).toBeNull();
  });

  it("reads Deflate and Stored XLSX archives preserving explicit numeric 0 vs absent/empty cells", () => {
    for (const compression of ["deflate", "store"] as const) {
      const bytes = buildSyntheticXlsx({
        compression,
        sheets: [
          {
            name: "GCID",
            rows: [
              {
                rowNumber: 1,
                cells: {
                  A: "Código",
                  B: { inline: "Universidad &amp; Centro" },
                  C: { richText: ["Ciencia ", "de Datos"] },
                  F: 0,
                  G: { emptyTag: true },
                  H: 4.5,
                  I: true,
                },
              },
            ],
          },
        ],
      });

      const wb = readXlsxWorkbook(bytes);
      expect(wb.sheets).toHaveLength(1);
      const row = wb.sheets[0]?.rows[0];
      expect(row?.cells.get("A")?.value).toBe("Código");
      expect(row?.cells.get("B")?.value).toBe("Universidad &amp; Centro");
      expect(row?.cells.get("C")?.value).toBe("Ciencia de Datos");
      expect(row?.cells.get("F")).toMatchObject({
        value: "0",
        valueType: "number",
      });
      // Self-closing empty tag `<c r="G1"/>` is NOT present and NEVER coerced to "0".
      expect(row?.cells.has("G")).toBe(false);
      expect(row?.cells.get("H")?.value).toBe("4.5");
      expect(row?.cells.get("I")?.value).toBe("TRUE");
    }
  });

  it("completely strips docProps/core.xml authorship PII, customXml/, drawings, hidden sheets and non-whitelisted columns", () => {
    const fakeCreator = "Dr. Autor Ficticio Secreto";
    const fakeLastEditor = "Dña. Editora Ficticia Privada";
    const fakeCustomXml =
      "<custom><contact>contacto.secreto@uam.test</contact></custom>";
    const fakeDrawing =
      "<xdr:wsDr><a:t>Dibujo Interno Privado</a:t></xdr:wsDr>";
    const fakeSheetRels =
      '<Relationships><Relationship Id="rId1" Target="https://privado.invalid/ficha" TargetMode="External"/></Relationships>';

    const bytes = buildSyntheticXlsx({
      coreProperties: {
        creator: fakeCreator,
        lastModifiedBy: fakeLastEditor,
        title: "Libro interno",
      },
      extraEntries: {
        "customXml/item1.xml": fakeCustomXml,
        "xl/drawings/drawing1.xml": fakeDrawing,
        "xl/worksheets/_rels/sheet1.xml.rels": fakeSheetRels,
      },
      sheets: [
        {
          name: "GCID",
          rows: [
            {
              rowNumber: 1,
              cells: {
                A: "N BERGEN01",
                B: "University of Bergen",
                L: "Columna interna con PII: privado@uam.test",
              },
            },
          ],
        },
        {
          name: "BorradorOculto",
          state: "hidden",
          rows: [
            {
              rowNumber: 1,
              cells: { A: "Secreto oculto" },
            },
          ],
        },
        {
          name: "OtraHoja",
          rows: [
            {
              rowNumber: 1,
              cells: { A: "No permitida" },
            },
          ],
        },
      ],
    });

    const wb = readXlsxWorkbook(bytes, {
      allowedSheets: ["GCID"],
      allowedColumns: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"],
    });

    expect(wb.sheets.map((s) => s.name)).toEqual(["GCID"]);
    expect(wb.hiddenSheets).toEqual(["BorradorOculto"]);
    expect(wb.skippedSheets).toEqual(["OtraHoja"]);
    expect(wb.sheets[0]?.rows[0]?.cells.has("L")).toBe(false);

    // Stripped metadata/auxiliary paths are tracked without ever reading their payloads.
    expect(wb.strippedPiiMetadataEntries).toEqual([
      "customXml/item1.xml",
      "docProps/core.xml",
      "xl/drawings/drawing1.xml",
      "xl/worksheets/_rels/sheet1.xml.rels",
    ]);

    const serialized = JSON.stringify(wb, (_key, value) =>
      value instanceof Map ? Object.fromEntries(value) : value,
    );
    expect(serialized).not.toContain(fakeCreator);
    expect(serialized).not.toContain(fakeLastEditor);
    expect(serialized).not.toContain("contacto.secreto@uam.test");
    expect(serialized).not.toContain("Dibujo Interno Privado");
    expect(serialized).not.toContain("privado.invalid");
    expect(serialized).not.toContain("privado@uam.test");
    expect(serialized).not.toContain("Secreto oculto");
  });

  it("never inflates or parses docProps/core.xml even if it contains disallowed XML declarations", () => {
    const bytes = buildSyntheticZip([
      {
        path: "docProps/core.xml",
        content:
          '<!DOCTYPE foo [<!ENTITY xxe "secret">]><cp:coreProperties><dc:creator>Autor Ficticio</dc:creator></cp:coreProperties>',
      },
      {
        path: "xl/workbook.xml",
        content:
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="GCID" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        path: "xl/_rels/workbook.xml.rels",
        content:
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        path: "xl/worksheets/sheet1.xml",
        content:
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>OK</t></is></c></row></sheetData></worksheet>',
      },
    ]);

    const wb = readXlsxWorkbook(bytes);
    expect(wb.sheets[0]?.rows[0]?.cells.get("A")?.value).toBe("OK");
    expect(wb.strippedPiiMetadataEntries).toContain("docProps/core.xml");
  });

  it("rejects XXE declarations inside workbook or worksheet XML", () => {
    const bytes = buildSyntheticZip([
      {
        path: "xl/workbook.xml",
        content:
          '<!DOCTYPE workbook [<!ENTITY xxe "bad">]><workbook><sheets><sheet name="GCID" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
    ]);

    expect(() => readXlsxWorkbook(bytes)).toThrow(XlsxReadError);
    try {
      readXlsxWorkbook(bytes);
    } catch (err) {
      expect((err as XlsxReadError).code).toBe("unsafe_xml");
    }
  });

  it("rejects path traversal, invalid ZIP bytes, CRC mismatch and oversized entries (ZIP-bomb guard)", () => {
    expect(() => readXlsxWorkbook(new Uint8Array([1, 2, 3, 4]))).toThrow(
      ZipReadError,
    );

    const traversalZip = buildSyntheticZip([
      { path: "../escape.xml", content: "<bad/>" },
    ]);
    expect(() => readXlsxWorkbook(traversalZip)).toThrow(ZipReadError);

    const bigText = "A".repeat(20_000);
    const largeXlsx = buildSyntheticXlsx({
      sheets: [
        {
          name: "GCID",
          rows: [{ rowNumber: 1, cells: { A: bigText } }],
        },
      ],
    });
    expect(() => readXlsxWorkbook(largeXlsx, { maxEntryBytes: 1_024 })).toThrow(
      ZipReadError,
    );

    // Corrupt a payload byte to trigger CRC-32 mismatch.
    const valid = buildSyntheticXlsx({
      compression: "store",
      sheets: [
        {
          name: "GCID",
          rows: [{ rowNumber: 1, cells: { A: "Hola" } }],
        },
      ],
    });
    const corrupted = valid.slice();
    const workbookMarker = Buffer.from("<workbook");
    const idx = Buffer.from(corrupted).indexOf(workbookMarker);
    expect(idx).toBeGreaterThan(0);
    corrupted[idx + 1] = 0x58; // 'X'
    expect(() => readXlsxWorkbook(corrupted)).toThrow(ZipReadError);
  });
});
