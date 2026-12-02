import { type AnalysisAuthError, getDestinationAnalysis } from "@ea/engine";
import { getActor } from "@ea/identity";

const PRIVATE_HEADERS = {
  "cache-control": "private, no-store",
} as const;

type RouteContext = {
  params: Promise<{ analysisId: string }>;
};

function jsonError(
  error: AnalysisAuthError | "invalid",
  status: number,
): Response {
  return Response.json({ error }, { status, headers: PRIVATE_HEADERS });
}

function statusForError(error: AnalysisAuthError | "invalid"): number {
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
  const { analysisId } = await context.params;
  const result = await getDestinationAnalysis(actor, analysisId);
  if (!result.ok) {
    return jsonError(result.error, statusForError(result.error));
  }
  return Response.json(
    { analysis: result.analysis },
    { status: 200, headers: PRIVATE_HEADERS },
  );
}
