import "server-only";

let warned = false;

/**
 * LINK_CODE_SECRET, or undefined when it is not set. Undefined means the access-code feature is OFF: the email has no code and
 * the client page stays open. The warning is logged once per server process, and nothing ever throws for a missing secret.
 */
export function getLinkSecret(): string | undefined {
  const s = (process.env.LINK_CODE_SECRET ?? "").trim();
  if (s) return s;
  if (!warned) {
    warned = true;
    console.warn(JSON.stringify({ level: "warn", event: "link_code_off", message: "LINK_CODE_SECRET is not set: client links have no access code and the client page is open to anyone with the link." }));
  }
  return undefined;
}
