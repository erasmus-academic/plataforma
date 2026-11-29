import { revokeTeamRole } from "@ea/identity";
import { runCommand } from "./run.ts";

// Usage: pnpm admin:revoke-team -- --email <email>
await runCommand({}, async (values) => {
  const { userId, revoked } = await revokeTeamRole({ email: values.email });
  return { action: "team role revoked", userId, revoked };
});
