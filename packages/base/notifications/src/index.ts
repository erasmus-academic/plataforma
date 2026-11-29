/** Notifications and email behind a port. */
import { z } from "zod";
import { consoleSender } from "./console.ts";
import { fileSender } from "./file.ts";
import type { EmailSender } from "./port.ts";

export const moduleInfo = { name: "notifications", layer: "base" } as const;

export type { EmailMessage, EmailSender } from "./port.ts";

const envSchema = z
  .object({
    EMAIL_TRANSPORT: z.enum(["console", "file"]),
    EMAIL_OUTBOX_FILE: z.string().min(1).optional(),
    NODE_ENV: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production") {
      ctx.addIssue({
        code: "custom",
        message:
          "EMAIL_TRANSPORT console and file are development adapters and are not allowed in production",
        path: ["EMAIL_TRANSPORT"],
      });
    }
    if (env.EMAIL_TRANSPORT === "file" && !env.EMAIL_OUTBOX_FILE) {
      ctx.addIssue({
        code: "custom",
        message: "EMAIL_OUTBOX_FILE is required when EMAIL_TRANSPORT=file",
        path: ["EMAIL_OUTBOX_FILE"],
      });
    }
  });

/**
 * Builds the adapter selected by EMAIL_TRANSPORT. Throws on invalid
 * configuration, so callers fail at startup rather than at the first send.
 * A real provider arrives with the deployment.
 */
export function createEmailSender(
  env: Record<string, string | undefined> = process.env,
): EmailSender {
  const config = envSchema.parse(env);
  return config.EMAIL_TRANSPORT === "file"
    ? fileSender(config.EMAIL_OUTBOX_FILE as string)
    : consoleSender();
}
