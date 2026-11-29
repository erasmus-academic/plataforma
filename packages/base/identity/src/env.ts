import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  APP_NAME: z.string().min(1).default("Erasmus Academic"),
  // EMAIL_TRANSPORT and EMAIL_OUTBOX_FILE are validated by @ea/notifications.
});

export type IdentityEnv = z.infer<typeof envSchema>;

export function readIdentityEnv(
  env: Record<string, string | undefined> = process.env,
): IdentityEnv {
  return envSchema.parse(env);
}
