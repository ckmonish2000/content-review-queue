import type { Locale } from "@crq/shared";

export interface Session {
  token: string;
  locale: Locale;
  reviewerId: string;
}

const COOKIE = "crq_session";
const MAX_AGE = 60 * 60 * 12; // 12h, matches JWT default

export function saveSession(s: Session): void {
  const value = encodeURIComponent(JSON.stringify(s));
  document.cookie = `${COOKIE}=${value}; path=/; max-age=${MAX_AGE}; samesite=lax`;
}

export function loadSession(): Session | null {
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`));
  if (!match) return null;
  try {
    return JSON.parse(decodeURIComponent(match.split("=").slice(1).join("="))) as Session;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  document.cookie = `${COOKIE}=; path=/; max-age=0`;
}
