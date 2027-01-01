import "server-only";
import nodemailer from "nodemailer";
import type { EmailMessage, EmailResult } from "./types";

// The one place that talks to an email provider. Chosen by EMAIL_PROVIDER: "mailtrap" (SMTP sandbox,
// mail is captured and not delivered) or "resend" (REST API, for production with a verified domain).
// Errors name the missing variable, never its value.

const TIMEOUT_MS = 20_000;

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see .env.example).`);
  return v;
}

export function currentProvider(): string {
  return (process.env.EMAIL_PROVIDER ?? "").trim().toLowerCase();
}

export async function sendEmail(msg: EmailMessage): Promise<EmailResult> {
  const provider = currentProvider();
  const from = need("EMAIL_FROM");
  if (provider === "mailtrap") return sendViaSmtp(msg, from);
  if (provider === "resend") return sendViaResend(msg, from);
  throw new Error(`EMAIL_PROVIDER must be "mailtrap" or "resend" (it is ${provider ? `"${provider}"` : "not set"}).`);
}

async function sendViaSmtp(msg: EmailMessage, from: string): Promise<EmailResult> {
  const port = Number(need("SMTP_PORT"));
  if (!Number.isInteger(port) || port <= 0) throw new Error("SMTP_PORT must be a port number.");
  const transport = nodemailer.createTransport({
    host: need("SMTP_HOST"), port,
    auth: { user: need("SMTP_USER"), pass: need("SMTP_PASS") },
    connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS,
  });
  try {
    const info = await transport.sendMail({
      from, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html,
      headers: { "X-Idempotency-Key": msg.idempotencyKey },
    });
    return { provider: "mailtrap", messageId: String(info.messageId ?? "") };
  } catch (err) {
    throw new Error(`SMTP send failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    transport.close();
  }
}

async function sendViaResend(msg: EmailMessage, from: string): Promise<EmailResult> {
  const key = need("RESEND_API_KEY");
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": msg.idempotencyKey },
      body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`Resend request failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
  if (!res.ok) throw new Error(`Resend rejected the email (HTTP ${res.status}): ${body.message ?? body.name ?? "no message"}`);
  if (!body.id) throw new Error("Resend accepted the request but returned no message id.");
  return { provider: "resend", messageId: body.id };
}
