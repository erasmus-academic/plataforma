import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { EmailSender } from "./port.ts";

/** Test adapter. Appends one JSON line per message to `path`. */
export function fileSender(path: string): EmailSender {
  return {
    async send(msg) {
      await mkdir(dirname(path), { recursive: true });
      await appendFile(path, `${JSON.stringify(msg)}\n`, "utf8");
    },
  };
}
