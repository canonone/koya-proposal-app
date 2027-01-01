import type { Instrumentation } from "next";

/**
 * Every unexpected server error (render, server action, route) becomes ONE structured JSON line in the server log.
 * The digest is the reference shown on the error page, so a user's report can be matched to this line.
 * Request headers and cookies are deliberately not logged.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const e = (err ?? {}) as { message?: unknown; digest?: unknown; stack?: unknown };
  console.error(JSON.stringify({
    level: "error",
    event: "request_error",
    digest: e.digest ? String(e.digest) : null,
    message: e.message ? String(e.message) : String(err),
    path: request.path.split("?")[0],
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    stack: typeof e.stack === "string" ? e.stack.split("\n").slice(0, 6).join("\n") : null,
  }));
};
