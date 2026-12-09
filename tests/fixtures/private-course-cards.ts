import { randomUUID } from "node:crypto";
import { saveEntry } from "@ea/institutions";
import {
  pazmanyConnector,
  recordSyntheticCapture,
  registerSource,
} from "@ea/sources";
import { buildSyntheticPdf } from "../../packages/core/sources/src/extraction/test-pdf.ts";

export async function privateCatalogueFixture() {
  const url = `https://example.test/${randomUUID()}`;
  const result = await saveEntry(
    "institution",
    null,
    {
      code: randomUUID(),
      name: "Institución ficticia de las fichas",
      country: "Ficticio",
      website: url,
      sourceUrl: url,
      sourceQuote: "Institución ficticia para prueba de catálogo.",
    },
    "synthetic-team",
  );
  if (!result.ok) throw new Error(result.error);
  const source = await registerSource({
    institutionId: result.id,
    url,
    connector: pazmanyConnector.id,
    kind: "pdf",
  });
  const { captureId } = await recordSyntheticCapture({
    sourceId: source.id,
    bytes: buildPrivateCataloguePdf(),
    contentType: "application/pdf",
    normalizer: pazmanyConnector.normalizer,
  });
  return { source, captureId };
}

export function buildPrivateCataloguePdf() {
  return buildSyntheticPdf({
    author: "FICTICIO AUTOR",
    pages: [
      ...Array.from({ length: 10 }, () => []),
      ["FICTICIO DIRECTORIO UNO", "SUBJECT NAME Directorio"],
      ["FICTICIO DIRECTORIO DOS", "SUBJECT CODE Directorio"],
      [
        "SUBJECT NAME Taller I",
        "SEMESTER SPRING",
        "SUBJECT CODE X-SYN-A",
        "ECTS CREDIT VALUE 3",
        "LECTURER FICTICIO ALFA",
        "COURSE DESCRIPTION",
      ],
      [
        "Contenido exclusivo alfa.",
        "SUBJECT NAME Taller II",
        "SEMESTER SPRING",
        "SUBJECT CODE X-SYN-B",
        "ECTS CREDIT VALUE 1-4",
        "LECTURER: FICTICIO BETA",
        "COURSE DESCRIPTION: NA.",
      ],
    ],
  });
}
