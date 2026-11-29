import { EmailClient } from "@azure/communication-email";
import type { EmailSender } from "./port.ts";

/** The part of EmailClient the adapter uses; lets tests inject a fake. */
export type AzureEmailClient = Pick<EmailClient, "beginSend">;

export function azureClient(connectionString: string): AzureEmailClient {
  return new EmailClient(connectionString);
}

/**
 * Production adapter (Azure Communication Services Email). Waits until the
 * service reports the outcome. Failures carry only the status, never the
 * recipient address or the message body.
 */
export function azureSender(
  client: AzureEmailClient,
  from: string,
): EmailSender {
  return {
    async send(msg) {
      const poller = await client.beginSend({
        senderAddress: from,
        recipients: { to: [{ address: msg.to }] },
        content: { subject: msg.subject, plainText: msg.text },
      });
      const result = await poller.pollUntilDone();
      if (result.status !== "Succeeded") {
        throw new Error(
          `Azure email send finished with status ${result.status}`,
        );
      }
    },
  };
}
