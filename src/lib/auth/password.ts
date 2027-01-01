// Password rules shared by the account page, password reset and the admin forms. Pure, so it runs on both sides.

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 72; // the limit of the hashing scheme behind Supabase auth

/** Returns an error message, or null. `confirm` is checked only when given. */
export function validateNewPassword(password: string, confirm?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `The password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `The password must be at most ${MAX_PASSWORD_LENGTH} characters.`;
  if (confirm !== undefined && password !== confirm) return "The two passwords do not match.";
  return null;
}

const SETS = ["abcdefghijkmnopqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%^&*-_+=?"];

function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n; // rejection sampling: no modulo bias
  const buf = new Uint32Array(1);
  do { globalThis.crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % n;
}

/** A random password with a letter of every kind (no look-alike characters). Uses Web Crypto. */
export function generatePassword(length = 16): string {
  const n = Math.max(length, MIN_PASSWORD_LENGTH);
  const all = SETS.join("");
  const chars = SETS.map((s) => s[randomBelow(s.length)]);
  while (chars.length < n) chars.push(all[randomBelow(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) { // shuffle
    const j = randomBelow(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
