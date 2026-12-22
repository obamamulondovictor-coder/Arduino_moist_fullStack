export interface Account {
  fullName: string;
  role: string;
  email: string;
  phone: string;
  farm: string;
  location: string;
  joinedAt: string;
}

export const ACCOUNT_KEY = "agrisense-account";
export const SESSION_KEY = "agrisense-session";
export const ACCOUNT_EVENT = "agrisense-account-change";
export const RELATED_KEYS = ["agrisense-settings", "searchValue"];

export const DEFAULT_ACCOUNT: Account = {
  fullName: "Obama Mulondo Victor",
  role: "Administrator",
  email: "obamamulondo6@gmail.com",
  phone: "+250 787 880 064",
  farm: "AgriSense Smart Irrigation",
  location: "Rwanda",
  joinedAt: new Date().toISOString(),
};

export function readAccount(): Account | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return { ...DEFAULT_ACCOUNT };
    const parsed = JSON.parse(raw) as Partial<Account>;
    return {
      fullName: parsed.fullName || DEFAULT_ACCOUNT.fullName,
      role: parsed.role || DEFAULT_ACCOUNT.role,
      email: parsed.email || DEFAULT_ACCOUNT.email,
      phone: parsed.phone || DEFAULT_ACCOUNT.phone,
      farm: parsed.farm || DEFAULT_ACCOUNT.farm,
      location: parsed.location || DEFAULT_ACCOUNT.location,
      joinedAt: parsed.joinedAt || DEFAULT_ACCOUNT.joinedAt,
    };
  } catch {
    return { ...DEFAULT_ACCOUNT };
  }
}

export function readSession(): { authenticated: boolean; wasDeleted: boolean } {
  try {
    const session = localStorage.getItem(SESSION_KEY);
    return {
      authenticated: session !== "signed-out" && session !== "deleted",
      wasDeleted: session === "deleted",
    };
  } catch {
    return { authenticated: true, wasDeleted: false };
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  const first = parts[0][0] || "";
  const second = parts.length > 1 ? parts[parts.length - 1][0] || "" : "";
  return (first + second).toUpperCase();
}
