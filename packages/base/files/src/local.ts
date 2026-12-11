import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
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

const SHARD = /^[a-f0-9]{2}$/;
const CAPTURE_NAME =
  /^([a-f0-9]{64})(\.[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.tmp)?$/;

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

async function captureEntries(directory: string) {
  try {
    if (!(await lstat(directory)).isDirectory()) return [];
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function isExpiredCaptureFile(
  path: string,
  cutoff: Date,
): Promise<boolean> {
  try {
    const file = await lstat(path);
    return file.isFile() && file.mtimeMs <= cutoff.getTime();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function* captureFiles(root: string) {
  const captures = join(root, "captures");
  for (const first of await captureEntries(captures)) {
    if (!first.isDirectory() || !SHARD.test(first.name)) continue;
    for (const second of await captureEntries(join(captures, first.name))) {
      if (!second.isDirectory() || !SHARD.test(second.name)) continue;
      const directory = join(captures, first.name, second.name);
      for (const entry of await captureEntries(directory)) {
        if (!entry.isFile()) continue;
        const match = CAPTURE_NAME.exec(entry.name);
        const hash = match?.[1];
        if (!hash?.startsWith(first.name + second.name)) continue;
        yield {
          key: `captures/${hash}`,
          path: join(directory, entry.name),
          temporary: Boolean(match?.[2]),
        };
      }
    }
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
    async pruneInterruptedWrites(cutoff, reconcile) {
      for await (const { key, path, temporary } of captureFiles(root)) {
        if (!(await isExpiredCaptureFile(path, cutoff))) continue;
        await reconcile(key, temporary, async () => {
          // A recovery can rewrite the file while the purger waits for the lock.
          if (await isExpiredCaptureFile(path, cutoff)) {
            await rm(path, { force: true });
          }
        });
      }
    },
  };
}
