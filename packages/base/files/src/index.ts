/** File storage: content-addressed and write-once (ADR-013). */
import { isAbsolute, resolve } from "node:path";
import { z } from "zod";
import {
  azureFileStore as azureAdapter,
  azureContainer,
  type BlobContainer,
} from "./azure.ts";
import { localFileStore as localAdapter } from "./local.ts";
import type { CaptureFileStore, FileStore } from "./port.ts";

export const moduleInfo = { name: "files", layer: "base" } as const;

export type { BlobContainer } from "./azure.ts";
export {
  assertExportKey,
  assertFileKey,
  type CaptureFileStore,
  FileIntegrityError,
  type FileKey,
  FileNotFoundError,
  type FileSpace,
  type FileStore,
  FileTooLargeError,
  fileKeyOf,
  InvalidFileKeyError,
  MAX_FILE_BYTES,
  type PutFileOptions,
  parseFileKey,
} from "./port.ts";

function withoutDeletion({ put, get, exists }: FileStore): FileStore {
  return { put, get, exists };
}

export function azureFileStore(container: BlobContainer): FileStore {
  return withoutDeletion(azureAdapter(container));
}

export function localFileStore(root: string): FileStore {
  return withoutDeletion(localAdapter(root));
}

const envSchema = z
  .object({
    FILES_DRIVER: z.enum(["local", "azure"]),
    FILES_LOCAL_DIR: z.string().min(1).optional(),
    FILES_CONTAINER: z
      .string()
      .regex(/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/)
      .default("files"),
    AZURE_STORAGE_CONNECTION_STRING: z.string().min(1).optional(),
    NODE_ENV: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.FILES_DRIVER !== "azure") {
      ctx.addIssue({
        code: "custom",
        message:
          "FILES_DRIVER local is a development adapter; only azure is allowed in production",
        path: ["FILES_DRIVER"],
      });
    }
    if (env.FILES_DRIVER === "local" && !env.FILES_LOCAL_DIR) {
      ctx.addIssue({
        code: "custom",
        message: "FILES_LOCAL_DIR is required when FILES_DRIVER=local",
        path: ["FILES_LOCAL_DIR"],
      });
    }
    if (env.FILES_DRIVER === "azure" && !env.AZURE_STORAGE_CONNECTION_STRING) {
      ctx.addIssue({
        code: "custom",
        message:
          "AZURE_STORAGE_CONNECTION_STRING is required when FILES_DRIVER=azure",
        path: ["AZURE_STORAGE_CONNECTION_STRING"],
      });
    }
  });

/**
 * Builds the adapter selected by FILES_DRIVER. Throws on invalid
 * configuration, so callers fail at startup rather than at the first write.
 */
export function createFileStore(
  env: Record<string, string | undefined> = process.env,
): FileStore {
  return withoutDeletion(createAdapter(env));
}

function createAdapter(
  env: Record<string, string | undefined>,
): CaptureFileStore {
  const config = envSchema.parse(env);
  if (config.FILES_DRIVER === "azure") {
    return azureAdapter(
      azureContainer(
        config.AZURE_STORAGE_CONNECTION_STRING as string,
        config.FILES_CONTAINER,
      ),
    );
  }
  const dir = config.FILES_LOCAL_DIR as string;
  return localAdapter(isAbsolute(dir) ? dir : resolve(dir));
}

let store: FileStore | undefined;
let captureStore: CaptureFileStore | undefined;

/** Lazy singleton for the running process. */
export function getFileStore(): FileStore {
  store ??= withoutDeletion(getCaptureFileStore());
  return store;
}

/** Provides deletion to sources. CI restricts imports of this capability. */
export function getCaptureFileStore(
  env?: Record<string, string | undefined>,
): CaptureFileStore {
  if (env) return createAdapter(env);
  captureStore ??= createAdapter(process.env);
  return captureStore;
}
