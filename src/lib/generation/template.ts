import { SECTION_KEYS, SECTION_TITLES, type GeneratedSection, type IntakeData, type SectionKey } from "./types";

// The structure below mirrors docs/brief/assets/proposal-template.md. It lives in code (not read
// from disk) so it also works in a serverless deployment. The header (client, prepared by,
// date) is rendered by the app, not here.

export const FALLBACK_LABEL = "Template draft, not AI-written.";

const val = (v: string | null | undefined, field: string) => (v && v.trim() ? v.trim() : `[TO CONFIRM: ${field}]`);

export function buildFallbackSections(i: IntakeData): GeneratedSection[] {
  const bodies: Record<SectionKey, string> = {
    introduction: [
      "Thank you for taking the time to speak with us. Based on our recent conversation, we have put together this customized proposal to help " +
        `${val(i.company_name, "company_name")} address the following needs:`,
      val(i.client_needs_summary, "client_needs_summary"),
      `We are excited about the opportunity to support you and believe this solution will help ${val(i.goals_and_objectives, "goals_and_objectives")}.`,
    ].join("\n\n"),
    proposed_solution: [
      `Here is a high-level overview of what we are proposing for ${val(i.client_name, "client_name")}.`,
      "### Project Scope",
      val(i.project_scope, "project_scope"),
      "### Recommended Approach",
      val(i.recommended_services, "recommended_services"),
      "This approach has been designed to create impact while staying practical for your current systems, team capacity, and goals.",
    ].join("\n\n"),
    deliverables: ["You can expect the following key deliverables:", val(i.recommended_services, "recommended_services")].join("\n\n"),
    timeline: [
      "We estimate this project can be completed within:",
      val(i.proposed_timeline, "proposed_timeline"),
      "This includes implementation, testing, and feedback iteration.",
    ].join("\n\n"),
    pricing: [
      "The estimated cost for this engagement is:",
      val(i.estimated_pricing, "estimated_pricing"),
      "If your needs change during the project, we will work with you to adjust the scope and pricing.",
    ].join("\n\n"),
    next_steps:
      "If you are happy with this proposal, we will send over an agreement to formalize the engagement and start the project. " +
      "You can reach us with any questions.\n\nLooking forward to working together.",
  };
  return SECTION_KEYS.map((key) => ({
    key,
    title: SECTION_TITLES[key],
    content: `${FALLBACK_LABEL}\n\n${bodies[key]}`,
  }));
}
