import { authorize, GLOBAL_RESOURCE, getActor } from "@ea/identity";
import { readReviewOriginal } from "@ea/sources";
import { isCaptureId } from "../../../../../equipo/revision/capture-id";

const downloadHeaders = {
  "Content-Type": "application/octet-stream",
  "Content-Disposition": 'attachment; filename="captura"',
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "private, no-store",
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ captureId: string }> },
) {
  const actor = await getActor(request.headers);
  const decision = authorize(actor, "team.catalog.review", GLOBAL_RESOURCE);
  if (!decision.allowed) {
    return new Response(null, {
      status: decision.reason === "unauthenticated" ? 401 : 403,
      headers: downloadHeaders,
    });
  }

  const { captureId } = await params;
  if (!isCaptureId(captureId)) {
    return new Response(null, { status: 400, headers: downloadHeaders });
  }

  const original = await readReviewOriginal(captureId);
  if (typeof original === "string") {
    return new Response(null, {
      status: original === "purged" ? 410 : 404,
      headers: downloadHeaders,
    });
  }

  // Never send the captured MIME type. Browsers must treat these bytes as
  // a download, including when a guide contains active HTML.
  return new Response(Buffer.from(original), { headers: downloadHeaders });
}
