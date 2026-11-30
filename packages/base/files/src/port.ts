import { createHash } from "node:crypto";

/** A file's key is the SHA-256 of its bytes, in lowercase hex. */
export type FileKey = string;

/**
 * Content-addressed, write-once storage. The same bytes always get the same
 * key, so storing them twice keeps one copy, and a stored file never changes.
 */
export interface FileStore {
  /** Stores the bytes (once) and returns their key. */
  put(bytes: Uint8Array): Promise<FileKey>;
  /** Returns the bytes; throws FileNotFoundError or FileIntegrityError. */
  get(key: FileKey): Promise<Uint8Array>;
  exists(key: FileKey): Promise<boolean>;
}

/** Captured course guides are a few MB at most; this stops runaway input. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

const KEY = /^[0-9a-f]{64}$/;

export class InvalidFileKeyError extends Error {
  override name = "InvalidFileKeyError";
}
export class FileNotFoundError extends Error {
  override name = "FileNotFoundError";
}
export class FileIntegrityError extends Error {
  override name = "FileIntegrityError";
}
export class FileTooLargeError extends Error {
  override name = "FileTooLargeError";
}

export function fileKeyOf(bytes: Uint8Array): FileKey {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Rejects anything but a SHA-256 key: keys also become paths and blob names. */
export function assertFileKey(key: string): asserts key is FileKey {
  if (!KEY.test(key)) throw new InvalidFileKeyError("invalid file key");
}

export function assertSize(bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new FileTooLargeError("file is larger than the allowed maximum");
  }
}

/** Checks that what came back is exactly what was stored under the key. */
export function verify(key: FileKey, bytes: Uint8Array): Uint8Array {
  if (fileKeyOf(bytes) !== key) {
    throw new FileIntegrityError("stored file does not match its key");
  }
  return bytes;
}
