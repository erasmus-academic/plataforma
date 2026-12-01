/** Accounts, sessions, memberships and the central authorization decision. */
export const moduleInfo = { name: "identity", layer: "base" } as const;

export { getActor } from "./actor.ts";
export {
  EmailNotVerifiedError,
  grantTeamRole,
  InvalidValidUntilError,
  type RepairedMembership,
  repairUsersWithoutMembership,
  revokeTeamRole,
  TeamRoleAlreadyGrantedError,
  UserNotFoundError,
} from "./admin.ts";
export { type Auth, getAuth } from "./auth.ts";
export {
  type Action,
  type ActiveMembership,
  type Actor,
  authorize,
  type Decision,
  GLOBAL_RESOURCE,
  type GlobalResource,
  hasActiveMembership,
  type InstitutionResource,
  membershipCovers,
  ownsResource,
  type Resource,
  type ResourceFor,
  type UserResource,
} from "./authorization.ts";
