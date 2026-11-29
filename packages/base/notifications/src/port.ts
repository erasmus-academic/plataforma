export type EmailMessage = { to: string; subject: string; text: string };

export interface EmailSender {
  send(msg: EmailMessage): Promise<void>;
}
