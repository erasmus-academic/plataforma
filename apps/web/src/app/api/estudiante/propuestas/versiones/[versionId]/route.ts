import { getActor } from "@ea/identity";
import { getProposalVersion } from "@ea/mobility";

const PRIVATE_HEADERS = {
  "cache-control": "private, no-store",
} as const;

type RouteContext = {
  params: Promise<{ versionId: string }>;
};

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status, headers: PRIVATE_HEADERS });
}

function statusForError(
  error: "unauthenticated" | "forbidden" | "mfa_required" | "invalid",
): number {
  switch (error) {
    case "unauthenticated":
      return 401;
    case "forbidden":
    case "mfa_required":
      return 403;
    case "invalid":
      return 400;
  }
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const actor = await getActor(request.headers);
  const { versionId } = await context.params;
  const result = await getProposalVersion(actor, versionId);
  if (!result.ok) {
    return jsonError(result.error, statusForError(result.error));
  }
  if (!result.version) {
    return jsonError("not_found", 404);
  }
  return Response.json(
    { version: result.version },
    { status: 200, headers: PRIVATE_HEADERS },
  );
}
