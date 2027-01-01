// Client email, following docs/brief/assets/client-email-template.md.

export type ClientEmailInput = { companyName: string; clientName: string; salespersonName: string; link: string; /** Access code, when the feature is on. */ code?: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function buildClientEmail({ companyName, clientName, salespersonName, link, code }: ClientEmailInput) {
  const subject = `Proposal for ${companyName}`;
  const text = [
    `Hi ${clientName},`,
    "",
    "Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.",
    "",
    `You can view the proposal here: ${link}`,
    ...(code ? ["", `Access code: ${code}`, "You will be asked for this code when you open the link."] : []),
    "",
    "This document outlines the project scope, timeline, pricing details, and recommended approach.",
    "",
    "If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.",
    "",
    "Looking forward to hearing your thoughts.",
    "",
    "Best regards,",
    "",
    salespersonName,
    "",
    "Koya Talent",
  ].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111827">
<p>Hi ${esc(clientName)},</p>
<p>Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.</p>
<p>You can view the proposal here: <a href="${esc(link)}">${esc(link)}</a></p>
${code ? `<p>Access code: <strong style="font-family:Consolas,Menlo,monospace;font-size:17px;letter-spacing:1px">${esc(code)}</strong><br>You will be asked for this code when you open the link.</p>\n` : ""}<p>This document outlines the project scope, timeline, pricing details, and recommended approach.</p>
<p>If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.</p>
<p>Looking forward to hearing your thoughts.</p>
<p>Best regards,</p>
<p>${esc(salespersonName)}<br>Koya Talent</p>
</div>`;
  return { subject, text, html };
}

// Internal notices (to managers and salespeople). Plain text plus simple HTML; every value is escaped.

const wrap = (inner: string) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111827">\n${inner}\n</div>`;

export type ManagerNoticeInput = { companyName: string; salespersonName: string; link: string };

/** Sent to every manager when a proposal is submitted for approval. The link needs a login. */
export function buildManagerNotice({ companyName, salespersonName, link }: ManagerNoticeInput) {
  const subject = `Proposal awaiting approval: ${companyName}`;
  const text = [
    "Hi,",
    "",
    `${salespersonName} has submitted a proposal for ${companyName} and it is waiting for your approval.`,
    "",
    `Open it here (you need to sign in): ${link}`,
    "",
    "Koya Talent proposal app",
  ].join("\n");
  const html = wrap(
    `<p>Hi,</p>\n<p>${esc(salespersonName)} has submitted a proposal for ${esc(companyName)} and it is waiting for your approval.</p>\n` +
    `<p>Open it here (you need to sign in): <a href="${esc(link)}">${esc(link)}</a></p>\n<p>Koya Talent proposal app</p>`,
  );
  return { subject, text, html };
}

export type ClientReplyNoticeInput = {
  kind: "accepted" | "commented"; companyName: string; clientName: string; comment?: string; link: string;
};

/** Sent to the proposal's salesperson when the client accepts or comments on the public page. */
export function buildClientReplyNotice({ kind, companyName, clientName, comment, link }: ClientReplyNoticeInput) {
  const subject = `Client ${kind}: ${companyName}`;
  const what = kind === "accepted" ? "accepted the proposal" : "left a comment on the proposal";
  const lines = [`${clientName} at ${companyName} has ${what}.`];
  if (comment) lines.push("", "Comment:", comment);
  const text = ["Hi,", "", ...lines, "", `Open the proposal here (you need to sign in): ${link}`, "", "Koya Talent proposal app"].join("\n");
  const html = wrap(
    `<p>Hi,</p>\n<p>${esc(clientName)} at ${esc(companyName)} has ${what}.</p>\n` +
    (comment ? `<p>Comment:</p>\n<blockquote style="margin:0 0 12px;padding:8px 12px;border-left:3px solid #d1d5db;white-space:pre-wrap">${esc(comment)}</blockquote>\n` : "") +
    `<p>Open the proposal here (you need to sign in): <a href="${esc(link)}">${esc(link)}</a></p>\n<p>Koya Talent proposal app</p>`,
  );
  return { subject, text, html };
}
