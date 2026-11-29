import { getAuth } from "@ea/identity";
import { toNextJsHandler } from "better-auth/next-js";

// Never prerendered, and nothing is read from the environment at import or
// build time: the Better Auth instance is created on the first request.
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return toNextJsHandler(getAuth()).GET(request);
}

export function POST(request: Request): Promise<Response> {
  return toNextJsHandler(getAuth()).POST(request);
}
