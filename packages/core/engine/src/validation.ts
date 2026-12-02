import { z } from "zod";

const uuidSchema = z.string().uuid();

export const screeningQuerySchema = z.strictObject({
  callId: uuidSchema.optional(),
  programmeId: uuidSchema.optional(),
  contextId: uuidSchema.optional(),
  ownerUserId: z.string().trim().min(1).max(128).optional(),
  asOf: z.iso.date().optional(),
});

export type ParsedScreeningQuery = z.infer<typeof screeningQuerySchema>;
