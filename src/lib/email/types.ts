export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Stable per proposal and approval round: the same key is sent again on a retry. */
  idempotencyKey: string;
};
export type EmailResult = { provider: string; messageId: string };
export type SendEmail = (msg: EmailMessage) => Promise<EmailResult>;
