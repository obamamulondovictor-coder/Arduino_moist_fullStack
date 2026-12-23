const REMEMBERED_PROFILES_KEY = "agrisense-remembered-profiles";
const MAX_PROFILES = 5;

export type RememberedProvider = "github" | "google" | "email" | "password";

export interface RememberedProfile {
  email: string;
  displayName: string;
  avatarUrl: string | null;
  lastProvider: RememberedProvider;
}

function isProvider(value: unknown): value is RememberedProvider {
  return value === "github" || value === "google" || value === "email" || value === "password";
}

export function readRememberedProfiles(): RememberedProfile[] {
  try {
    const raw = localStorage.getItem(REMEMBERED_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is RememberedProfile =>
          Boolean(entry) &&
          typeof entry.email === "string" &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry.email),
      )
      .slice(0, MAX_PROFILES)
      .map((entry) => ({
        email: entry.email,
        displayName: typeof entry.displayName === "string" ? entry.displayName : entry.email.split("@")[0],
        avatarUrl: typeof entry.avatarUrl === "string" ? entry.avatarUrl : null,
        lastProvider: isProvider(entry.lastProvider) ? entry.lastProvider : "email",
      }));
  } catch {
    return [];
  }
}

export function rememberProfile(profile: RememberedProfile): void {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) return;
  const email = profile.email.trim().toLowerCase();
  const next = [
    {
      email,
      displayName: profile.displayName.trim() || email.split("@")[0],
      avatarUrl: profile.avatarUrl,
      lastProvider: profile.lastProvider,
    },
    ...readRememberedProfiles().filter((entry) => entry.email !== email),
  ].slice(0, MAX_PROFILES);
  try {
    localStorage.setItem(REMEMBERED_PROFILES_KEY, JSON.stringify(next));
  } catch {
    return;
  }
}

export function removeRememberedProfile(email: string): void {
  const normalized = email.trim().toLowerCase();
  const next = readRememberedProfiles().filter((entry) => entry.email !== normalized);
  try {
    localStorage.setItem(REMEMBERED_PROFILES_KEY, JSON.stringify(next));
  } catch {
    return;
  }
}
