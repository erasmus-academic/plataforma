/** Notifications and email behind a port. */
import { z } from "zod";
import { azureClient, azureSender } from "./azure.ts";
import { consoleSender } from "./console.ts";
import { fileSender } from "./file.ts";
import type { EmailSender } from "./port.ts";

export const moduleInfo = { name: "notifications", layer: "base" } as const;

export type { EmailMessage, EmailSender } from "./port.ts";

const envSchema = z
  .object({
    EMAIL_TRANSPORT: z.enum(["console", "file", "azure"]),
    EMAIL_OUTBOX_FILE: z.string().min(1).optional(),
    ACS_CONNECTION_STRING: z.string().min(1).optional(),
    EMAIL_FROM: z.email().optional(),
    NODE_ENV: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.EMAIL_TRANSPORT !== "azure") {
      ctx.addIssue({
        code: "custom",
        message:
          "EMAIL_TRANSPORT console and file are development adapters; only azure is allowed in production",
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
    if (env.EMAIL_TRANSPORT === "azure") {
      for (const key of ["ACS_CONNECTION_STRING", "EMAIL_FROM"] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: "custom",
            message: `${key} is required when EMAIL_TRANSPORT=azure`,
            path: [key],
          });
        }
      }
    }
  });

/**
 * Builds the adapter selected by EMAIL_TRANSPORT. Throws on invalid
 * configuration, so callers fail at startup rather than at the first send.
 */
export function createEmailSender(
  env: Record<string, string | undefined> = process.env,
): EmailSender {
  const config = envSchema.parse(env);
  switch (config.EMAIL_TRANSPORT) {
    case "azure":
      return azureSender(
        azureClient(config.ACS_CONNECTION_STRING as string),
        config.EMAIL_FROM as string,
      );
    case "file":
      return fileSender(config.EMAIL_OUTBOX_FILE as string);
    default:
      return consoleSender();
  }
}
