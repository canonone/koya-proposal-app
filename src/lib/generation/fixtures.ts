import { SECTION_KEYS, SECTION_TITLES, type IntakeData, type ModelCallResult } from "./types";

export const intake: IntakeData = {
  client_name: "Jane Doe", client_email: "jane@acme.com", company_name: "Acme Ltd",
  date_of_call: "2026-05-01", salesperson_name: "Sam Seller",
  client_needs_summary: "Acme needs a new marketing website.",
  project_scope: "A five page website with a contact form.",
  goals_and_objectives: "Generate more leads.",
  recommended_services: "Design and development.",
  proposed_timeline: "Six weeks, starting 2026-06-01.",
  estimated_pricing: "$5,000 fixed price.",
};

export function replyJson(overrides: Record<string, string> = {}): string {
  return JSON.stringify({
    sections: SECTION_KEYS.map((key) => ({
      key, title: SECTION_TITLES[key], content_md: overrides[key] ?? `Content for ${key}.`,
    })),
    gaps: [],
    materials_used: [{ section: "proposed_solution", material: "notes.txt" }],
  });
}

export const reply = (text: string): ModelCallResult => ({
  text, model: "claude-sonnet-5-5", inputTokens: 100, outputTokens: 200, stopReason: "end_turn",
});
