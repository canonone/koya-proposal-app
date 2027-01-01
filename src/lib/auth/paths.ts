/** Pages a signed-out visitor may open. Everything else redirects to /login. (/p/ is handled separately in the proxy.) */
export const PUBLIC_PATHS = ["/login", "/forgot-password", "/reset-password", "/auth/confirm"] as const;

export const isPublicPath = (pathname: string): boolean => (PUBLIC_PATHS as readonly string[]).includes(pathname);
