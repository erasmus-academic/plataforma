import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import {
  assertCaptureKey,
  assertFileKey,
  assertSize,
  type CaptureFileStore,
  type FileKey,
  FileNotFoundError,
  fileKeyOf,
  parseFileKey,
  verify,
} from "./port.ts";

/** [space/]ab/cd/abcd…: keeps directories small. The key is validated first. */
function pathFor(root: string, key: FileKey): string {
  const { space, sha256 } = parseFileKey(key);
  return space
    ? join(root, space, sha256.slice(0, 2), sha256.slice(2, 4), sha256)
    : join(root, sha256.slice(0, 2), sha256.slice(2, 4), sha256);
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/**
 * Development and test adapter: files on the local disk. Writes go to a
 * temporary name and are renamed into place, so a reader never sees half a
 * file, and an existing file is never rewritten.
 */
export function localFileStore(root: string): CaptureFileStore {
  return {
    async put(bytes, options) {
      assertSize(bytes);
      const key = fileKeyOf(bytes, options?.space);
      const path = pathFor(root, key);
      if (await fileExists(path)) return key;
      await mkdir(join(path, ".."), { recursive: true });
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, bytes, { flag: "wx" });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
      return key;
    },
    async get(key) {
      assertFileKey(key);
      try {
        return verify(key, new Uint8Array(await readFile(pathFor(root, key))));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new FileNotFoundError("file not found");
        }
        throw error;
      }
    },
    async exists(key) {
      assertFileKey(key);
      return fileExists(pathFor(root, key));
    },
    async delete(key) {
      assertCaptureKey(key);
      try {
        await unlink(pathFor(root, key));
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
      }
    },
  };
}
