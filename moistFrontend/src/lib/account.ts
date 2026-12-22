import { SESSION_TOKEN_KEY } from "./authSync";

export interface Account {
  userId: string;
  fullName: string;
  role: string;
  email: string;
  phone: string;
  farm: string;
  location: string;
  joinedAt: string;
  avatarUrl?: string | null;
  provider?: string;
}

export const ACCOUNT_KEY = "agrisense-account";
export const SESSION_KEY = "agrisense-session";
export const ACCOUNT_EVENT = "agrisense-account-change";
export const RELATED_KEYS = ["agrisense-settings", "searchValue"];

export const DEFAULT_ACCOUNT: Account = {
  userId: "",
  fullName: "",
  role: "Administrator",
  email: "",
  phone: "",
  farm: "AgriSense Smart Irrigation",
  location: "",
  joinedAt: new Date().toISOString(),
};

export function readAccount(): Account | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Account>;
    return {
      userId: parsed.userId || "",
      fullName: parsed.fullName || "",
      role: parsed.role || DEFAULT_ACCOUNT.role,
      email: parsed.email || "",
      phone: parsed.phone || "",
      farm: parsed.farm || DEFAULT_ACCOUNT.farm,
      location: parsed.location || "",
      joinedAt: parsed.joinedAt || DEFAULT_ACCOUNT.joinedAt,
      avatarUrl: parsed.avatarUrl || null,
      provider: parsed.provider || "session",
    };
  } catch {
    return null;
  }
}

export function readSession(): { authenticated: boolean; wasDeleted: boolean } {
  try {
    const session = localStorage.getItem(SESSION_KEY);
    const token = localStorage.getItem(SESSION_TOKEN_KEY);
    return {
      authenticated: Boolean(token) && session !== "signed-out" && session !== "deleted",
      wasDeleted: session === "deleted",
    };
  } catch {
    return { authenticated: false, wasDeleted: false };
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  const first = parts[0][0] || "";
  const second = parts.length > 1 ? parts[parts.length - 1][0] || "" : "";
  return (first + second).toUpperCase();
}
