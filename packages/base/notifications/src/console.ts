import type { EmailSender } from "./port.ts";

/** Development adapter. Prints subject and text, never the recipient address. */
export function consoleSender(
  write: (line: string) => void = (line) => console.log(line),
): EmailSender {
  return {
    async send(msg) {
      write(`[email] ${msg.subject}\n${msg.text}`);
    },
  };
}
