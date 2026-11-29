import { type Action, type Actor, authorize, getActor } from "@ea/identity";
import { headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";

type SignedInActor = Extract<Actor, { kind: "user" }>;

/**
 * The gate of every protected page. It only translates the decision of the
 * central authorization (`authorize`) into navigation; it holds no rules.
 *
 * Call it at the top of each protected `page.tsx`: layouts do not run again on
 * client-side navigation, so a check in a layout alone is not enough.
 *
 * `currentPath` is the path of the page (a constant of the caller, never user
 * input); it is where sign-in returns to.
 */
export async function requireAccess(
  action: Action,
  currentPath: string,
): Promise<SignedInActor> {
  const actor = await getActor(await headers());
  const decision = authorize(actor, action);
  if (decision.allowed && actor.kind === "user") return actor;

  const reason = decision.allowed ? "unauthenticated" : decision.reason;
  switch (reason) {
    case "unauthenticated":
      return redirect(`/entrar?siguiente=${encodeURIComponent(currentPath)}`);
    case "mfa_required":
      return redirect("/cuenta/seguridad?motivo=equipo");
    default:
      return forbidden();
  }
}
