import { inflateRawSync } from "node:zlib";

export const MAX_ZIP_ARCHIVE_BYTES = 20 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 512;
export const MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES = 16 * 1024 * 1024;
export const MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;

const EOCD_MIN_LENGTH = 22;
const MAX_EOCD_COMMENT_LENGTH = 65_535;
const CENTRAL_DIR_HEADER_SIZE = 46;
const LOCAL_FILE_HEADER_SIZE = 30;

const FLAG_ENCRYPTED = 0x0001;
const FLAG_UTF8 = 0x0800;

export type ZipReadErrorCode =
  | "archive_too_large"
  | "invalid_zip"
  | "unsupported_zip64"
  | "encrypted_entry"
  | "unsupported_compression"
  | "too_many_entries"
  | "unsafe_entry_path"
  | "entry_too_large"
  | "total_size_exceeded"
  | "crc_mismatch"
  | "corrupt_deflate";

export class ZipReadError extends Error {
  override name = "ZipReadError";
  readonly code: ZipReadErrorCode;

  constructor(code: ZipReadErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export type ZipEntryMetadata = {
  readonly path: string;
  readonly compressionMethod: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly crc32: number;
  readonly localHeaderOffset: number;
};

export type ZipArchiveIndex = {
  readonly entries: ReadonlyMap<string, ZipEntryMetadata>;
  readonly entryPaths: readonly string[];
};

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** Pure deterministic IEEE 802.3 CRC-32 checksum over a byte buffer. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i++) {
    const byte = bytes[i] as number;
    const tableEntry = CRC32_TABLE[(crc ^ byte) & 0xff] as number;
    crc = tableEntry ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function normalizeZipPath(rawName: string): string {
  if (rawName.includes("\0")) {
    throw new ZipReadError(
      "unsafe_entry_path",
      "ZIP entry path contains null byte",
    );
  }
  const normalized = rawName.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized.split("/");
  for (const segment of segments) {
    if (segment === "..") {
      throw new ZipReadError(
        "unsafe_entry_path",
        `ZIP entry path escapes archive root: "${rawName}"`,
      );
    }
  }
  return normalized;
}

function findEocdOffset(view: DataView, byteLength: number): number {
  if (byteLength < EOCD_MIN_LENGTH) {
    throw new ZipReadError("invalid_zip", "ZIP archive is truncated");
  }
  const minOffset = Math.max(
    0,
    byteLength - EOCD_MIN_LENGTH - MAX_EOCD_COMMENT_LENGTH,
  );
  for (
    let offset = byteLength - EOCD_MIN_LENGTH;
    offset >= minOffset;
    offset--
  ) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      const commentLen = view.getUint16(offset + 20, true);
      if (offset + EOCD_MIN_LENGTH + commentLen === byteLength) {
        return offset;
      }
    }
  }
  throw new ZipReadError(
    "invalid_zip",
    "ZIP End of Central Directory signature not found",
  );
}

/**
 * Indexes all non-directory entries in a ZIP archive from its Central Directory
 * without decompressing any file contents. Enforces strict bounds and rejects
 * path traversal, encryption and ZIP64 archives.
 */
export function indexZipArchive(
  bytes: Uint8Array,
  options: { maxArchiveBytes?: number; maxEntries?: number } = {},
): ZipArchiveIndex {
  const maxArchiveBytes = options.maxArchiveBytes ?? MAX_ZIP_ARCHIVE_BYTES;
  const maxEntries = options.maxEntries ?? MAX_ZIP_ENTRIES;

  if (bytes.byteLength > maxArchiveBytes) {
    throw new ZipReadError(
      "archive_too_large",
      `ZIP archive exceeds limit (${bytes.byteLength} > ${maxArchiveBytes} bytes)`,
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(view, bytes.byteLength);

  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const startDisk = view.getUint16(eocdOffset + 6, true);
  if (diskNumber !== 0 || startDisk !== 0) {
    throw new ZipReadError(
      "invalid_zip",
      "Multi-disk ZIP archives are not supported",
    );
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  if (
    totalEntries === 0xffff ||
    centralDirSize === 0xffffffff ||
    centralDirOffset === 0xffffffff
  ) {
    throw new ZipReadError(
      "unsupported_zip64",
      "ZIP64 archives are not supported",
    );
  }
  if (totalEntries > maxEntries) {
    throw new ZipReadError(
      "too_many_entries",
      `ZIP archive has too many entries (${totalEntries} > ${maxEntries})`,
    );
  }
  if (centralDirOffset + centralDirSize > eocdOffset) {
    throw new ZipReadError(
      "invalid_zip",
      "ZIP Central Directory extends past EOCD record",
    );
  }

  const entries = new Map<string, ZipEntryMetadata>();
  const entryPaths: string[] = [];
  const utf8Decoder = new TextDecoder("utf-8");
  const latin1Decoder = new TextDecoder("latin1");

  let cursor = centralDirOffset;
  const centralDirEnd = centralDirOffset + centralDirSize;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + CENTRAL_DIR_HEADER_SIZE > centralDirEnd) {
      throw new ZipReadError(
        "invalid_zip",
        "Truncated ZIP Central Directory entry",
      );
    }
    if (view.getUint32(cursor, true) !== CENTRAL_DIR_SIGNATURE) {
      throw new ZipReadError(
        "invalid_zip",
        "Invalid ZIP Central Directory entry signature",
      );
    }

    const flags = view.getUint16(cursor + 8, true);
    const compressionMethod = view.getUint16(cursor + 10, true);
    const expectedCrc32 = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const fileNameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new ZipReadError(
        "unsupported_zip64",
        "ZIP64 entry sizes are not supported",
      );
    }

    const nameStart = cursor + CENTRAL_DIR_HEADER_SIZE;
    const nameEnd = nameStart + fileNameLen;
    const nextCursor = nameEnd + extraLen + commentLen;
    if (nextCursor > centralDirEnd) {
      throw new ZipReadError(
        "invalid_zip",
        "ZIP Central Directory entry extends past directory end",
      );
    }

    const rawNameBytes = bytes.subarray(nameStart, nameEnd);
    const rawName =
      (flags & FLAG_UTF8) !== 0
        ? utf8Decoder.decode(rawNameBytes)
        : latin1Decoder.decode(rawNameBytes);
    const normalizedPath = normalizeZipPath(rawName);

    cursor = nextCursor;

    // Skip explicit directory entries.
    if (!normalizedPath || normalizedPath.endsWith("/")) {
      continue;
    }
    if ((flags & FLAG_ENCRYPTED) !== 0) {
      throw new ZipReadError(
        "encrypted_entry",
        `Encrypted ZIP entry is not supported: "${normalizedPath}"`,
      );
    }

    const metadata: ZipEntryMetadata = {
      path: normalizedPath,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      crc32: expectedCrc32,
      localHeaderOffset,
    };

    if (!entries.has(normalizedPath)) {
      entryPaths.push(normalizedPath);
    }
    entries.set(normalizedPath, metadata);
  }

  return { entries, entryPaths };
}

/**
 * Inflates a single indexed ZIP entry with strict uncompressed byte bounds and
 * CRC-32 verification. Supports Stored (0) and Deflate (8) via `node:zlib`.
 */
export function extractZipEntry(
  bytes: Uint8Array,
  entry: ZipEntryMetadata,
  options: { maxEntryBytes?: number } = {},
): Uint8Array {
  const maxEntryBytes =
    options.maxEntryBytes ?? MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES;
  if (entry.uncompressedSize > maxEntryBytes) {
    throw new ZipReadError(
      "entry_too_large",
      `ZIP entry "${entry.path}" exceeds uncompressed limit (${entry.uncompressedSize} > ${maxEntryBytes} bytes)`,
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offset = entry.localHeaderOffset;
  if (offset + LOCAL_FILE_HEADER_SIZE > bytes.byteLength) {
    throw new ZipReadError(
      "invalid_zip",
      `Local file header out of bounds for "${entry.path}"`,
    );
  }
  if (view.getUint32(offset, true) !== LOCAL_FILE_HEADER_SIGNATURE) {
    throw new ZipReadError(
      "invalid_zip",
      `Invalid local file header signature for "${entry.path}"`,
    );
  }

  const localNameLen = view.getUint16(offset + 26, true);
  const localExtraLen = view.getUint16(offset + 28, true);
  const dataStart =
    offset + LOCAL_FILE_HEADER_SIZE + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.byteLength) {
    throw new ZipReadError(
      "invalid_zip",
      `Compressed payload out of bounds for "${entry.path}"`,
    );
  }

  const compressed = bytes.subarray(dataStart, dataEnd);
  let output: Uint8Array;

  if (entry.compressionMethod === 0) {
    if (compressed.byteLength > maxEntryBytes) {
      throw new ZipReadError(
        "entry_too_large",
        `Stored ZIP entry "${entry.path}" exceeds limit`,
      );
    }
    output = compressed.slice();
  } else if (entry.compressionMethod === 8) {
    try {
      const inflated = inflateRawSync(compressed, {
        maxOutputLength: maxEntryBytes,
      });
      output = new Uint8Array(
        inflated.buffer,
        inflated.byteOffset,
        inflated.byteLength,
      );
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === "ERR_BUFFER_TOO_LARGE" || code === "ERR_OUT_OF_RANGE") {
        throw new ZipReadError(
          "entry_too_large",
          `Deflated ZIP entry "${entry.path}" exceeded uncompressed size cap`,
        );
      }
      throw new ZipReadError(
        "corrupt_deflate",
        `Failed to inflate ZIP entry "${entry.path}"`,
      );
    }
  } else {
    throw new ZipReadError(
      "unsupported_compression",
      `Unsupported ZIP compression method ${entry.compressionMethod} for "${entry.path}"`,
    );
  }

  if (output.byteLength !== entry.uncompressedSize) {
    throw new ZipReadError(
      "invalid_zip",
      `Uncompressed size mismatch for "${entry.path}"`,
    );
  }

  const actualCrc = crc32(output);
  if (actualCrc !== entry.crc32) {
    throw new ZipReadError(
      "crc_mismatch",
      `CRC-32 checksum mismatch for "${entry.path}"`,
    );
  }

  return output;
}

export type ZipBudgetTracker = {
  totalBytes: number;
  readonly maxTotalBytes: number;
  readonly maxEntryBytes: number;
};

export function createZipBudgetTracker(
  options: { maxEntryBytes?: number; maxTotalBytes?: number } = {},
): ZipBudgetTracker {
  return {
    totalBytes: 0,
    maxEntryBytes: options.maxEntryBytes ?? MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES,
    maxTotalBytes: options.maxTotalBytes ?? MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES,
  };
}

/** Extracts an entry while enforcing the cumulative uncompressed archive budget. */
export function extractZipEntryWithBudget(
  bytes: Uint8Array,
  entry: ZipEntryMetadata,
  budget: ZipBudgetTracker,
): Uint8Array {
  const remaining = budget.maxTotalBytes - budget.totalBytes;
  if (entry.uncompressedSize > remaining) {
    throw new ZipReadError(
      "total_size_exceeded",
      `ZIP total uncompressed bytes exceeded limit (${budget.maxTotalBytes})`,
    );
  }
  const output = extractZipEntry(bytes, entry, {
    maxEntryBytes: Math.min(budget.maxEntryBytes, remaining),
  });
  budget.totalBytes += output.byteLength;
  return output;
}
