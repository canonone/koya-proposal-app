// Client email, following docs/brief/assets/client-email-template.md.

export type ClientEmailInput = { companyName: string; clientName: string; salespersonName: string; link: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function buildClientEmail({ companyName, clientName, salespersonName, link }: ClientEmailInput) {
  const subject = `Proposal for ${companyName}`;
  const text = [
    `Hi ${clientName},`,
    "",
    "Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.",
    "",
    `You can view the proposal here: ${link}`,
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
<p>This document outlines the project scope, timeline, pricing details, and recommended approach.</p>
<p>If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.</p>
<p>Looking forward to hearing your thoughts.</p>
<p>Best regards,</p>
<p>${esc(salespersonName)}<br>Koya Talent</p>
</div>`;
  return { subject, text, html };
}
