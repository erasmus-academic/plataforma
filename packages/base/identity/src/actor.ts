import { getAuth } from "./auth.ts";
import type { Actor } from "./authorization.ts";
import { loadActiveMemberships } from "./memberships.ts";

/** Resolves who is making the request: a visitor or a user with memberships. */
export async function getActor(headers: Headers): Promise<Actor> {
  const session = await getAuth().api.getSession({ headers });
  if (!session) return { kind: "visitor" };
  return {
    kind: "user",
    userId: session.user.id,
    mfaEnabled: session.user.twoFactorEnabled === true,
    memberships: await loadActiveMemberships(session.user.id),
  };
}
