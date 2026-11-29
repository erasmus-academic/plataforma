/** Accounts, sessions, memberships and the central authorization decision. */
export const moduleInfo = { name: "identity", layer: "base" } as const;

export { type Auth, getAuth } from "./auth.ts";
