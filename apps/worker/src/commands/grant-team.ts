import { grantTeamRole } from "@ea/identity";
import { runCommand } from "./run.ts";

// Usage: pnpm admin:grant-team -- --email <email> [--granted-by <userId>] [--valid-until <ISO date>]
await runCommand<{ "granted-by"?: string; "valid-until"?: string }>(
  { "granted-by": { type: "string" }, "valid-until": { type: "string" } },
  async (values) => {
    const validUntil = values["valid-until"]
      ? new Date(values["valid-until"])
      : null;
    const { userId, membershipId } = await grantTeamRole({
      email: values.email,
      grantedBy: values["granted-by"] ?? null,
      validUntil,
    });
    return { action: "team role granted", userId, membershipId };
  },
);
