import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ACCOUNT_EVENT,
  ACCOUNT_KEY,
  DEFAULT_ACCOUNT,
  RELATED_KEYS,
  SESSION_KEY,
  readAccount,
  readSession,
  type Account,
} from "../lib/account";
import { broadcastAuthEvent, subscribeAuthEvents } from "../lib/authSync";
import {
  rememberProfile,
  removeRememberedProfile,
  type RememberedProvider,
} from "../lib/rememberedProfiles";

function toRememberedProvider(provider: string | null | undefined): RememberedProvider {
  if (provider === "github" || provider === "google" || provider === "password") return provider;
  return "email";
}
import { AccountContext, type AccountContextValue } from "./accountContext";
import { clearSessionToken, fetchMe, getStoredToken, type SessionUser } from "../services/api";

function notifyAccountChange() {
  window.dispatchEvent(new Event(ACCOUNT_EVENT));
}

function clearRelatedKeys() {
  for (const key of RELATED_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

function applySignedOut(deleted: boolean) {
  clearSessionToken();
  try {
    localStorage.removeItem(ACCOUNT_KEY);
    localStorage.setItem(SESSION_KEY, deleted ? "deleted" : "signed-out");
  } catch {
    // ignore
  }
  clearRelatedKeys();
}

export default function AccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(() => readAccount());
  const [session, setSession] = useState(() => readSession());

  const syncFromStorage = useCallback(() => {
    setAccount(readAccount());
    setSession(readSession());
  }, []);

  const hydrateAccount = useCallback(async () => {
    if (!getStoredToken()) {
      syncFromStorage();
      return;
    }
    try {
      const user = await fetchMe();
      const previous = readAccount();
      const next: Account = {
        ...DEFAULT_ACCOUNT,
        ...previous,
        userId: user.id,
        email: user.email,
        fullName: user.fullName || previous?.fullName || user.email.split("@")[0],
        avatarUrl: user.avatarUrl ?? previous?.avatarUrl ?? null,
        provider: user.provider || previous?.provider || "session",
        role: (user as any).role || previous?.role || (user.email && ["obamamulondovictor@gmail.com","obamamulondo6@gmail.com"].includes(user.email.toLowerCase()) ? "admin" : "user"),
        joinedAt: previous?.joinedAt || DEFAULT_ACCOUNT.joinedAt,
      };
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
      localStorage.setItem(SESSION_KEY, "active");
      rememberProfile({
        email: next.email,
        displayName: next.fullName,
        avatarUrl: next.avatarUrl ?? null,
        lastProvider: toRememberedProvider(next.provider),
      });
      setAccount(next);
      setSession({ authenticated: true, wasDeleted: false });
    } catch {
      applySignedOut(false);
      setAccount(null);
      setSession({ authenticated: false, wasDeleted: false });
    }
  }, [syncFromStorage]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void hydrateAccount();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hydrateAccount]);

  useEffect(() => {
    window.addEventListener("storage", syncFromStorage);
    window.addEventListener(ACCOUNT_EVENT, syncFromStorage);
    return () => {
      window.removeEventListener("storage", syncFromStorage);
      window.removeEventListener(ACCOUNT_EVENT, syncFromStorage);
    };
  }, [syncFromStorage]);

  useEffect(() => {
    return subscribeAuthEvents((event) => {
      if (
        event.type === "logout" ||
        event.type === "deleted" ||
        event.type === "session-revoked"
      ) {
        const deleted = event.type === "deleted";
        applySignedOut(deleted);
        setAccount(null);
        setSession({ authenticated: false, wasDeleted: deleted });
        notifyAccountChange();
        return;
      }
      if (event.type === "login") {
        void hydrateAccount();
        return;
      }
      if (event.type === "account-updated") {
        syncFromStorage();
      }
    });
  }, [hydrateAccount, syncFromStorage]);

  const updateAccount = useCallback((patch: Partial<Account>) => {
    setAccount((previous) => {
      const base = previous ?? { ...DEFAULT_ACCOUNT };
      const next: Account = { ...base, ...patch };
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
      return next;
    });
    notifyAccountChange();
    broadcastAuthEvent("account-updated");
  }, []);

  const createAccount = useCallback((details: Partial<Account>) => {
    const next: Account = {
      ...DEFAULT_ACCOUNT,
      ...details,
      fullName: details.fullName?.trim() || DEFAULT_ACCOUNT.fullName,
      email: details.email?.trim() || DEFAULT_ACCOUNT.email,
      joinedAt: new Date().toISOString(),
    };
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
    localStorage.setItem(SESSION_KEY, "active");
    setAccount(next);
    setSession({ authenticated: true, wasDeleted: false });
    notifyAccountChange();
    broadcastAuthEvent("login");
  }, []);

  const signIn = useCallback(() => {
    const active = readAccount() ?? { ...DEFAULT_ACCOUNT };
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(active));
    localStorage.setItem(SESSION_KEY, "active");
    setAccount(active);
    setSession({ authenticated: true, wasDeleted: false });
    notifyAccountChange();
    broadcastAuthEvent("login");
  }, []);

  const signInWithSession = useCallback((user: SessionUser) => {
    const previous = readAccount();
    const next: Account = {
      ...DEFAULT_ACCOUNT,
      ...previous,
      userId: user.id,
      email: user.email,
      fullName: user.fullName || previous?.fullName || user.email.split("@")[0],
      avatarUrl: user.avatarUrl ?? previous?.avatarUrl ?? null,
      provider: user.provider || previous?.provider || "session",
      role: user.role || previous?.role || (["obamamulondovictor@gmail.com","obamamulondo6@gmail.com"].includes((user.email||"").toLowerCase()) ? "admin" : "user"),
      joinedAt: previous?.joinedAt || DEFAULT_ACCOUNT.joinedAt,
    };
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
    localStorage.setItem(SESSION_KEY, "active");
    rememberProfile({
      email: next.email,
      displayName: next.fullName,
      avatarUrl: next.avatarUrl ?? null,
      lastProvider: toRememberedProvider(next.provider),
    });
    setAccount(next);
    setSession({ authenticated: true, wasDeleted: false });
    notifyAccountChange();
    broadcastAuthEvent("login");
  }, []);

  const logOut = useCallback(() => {
    applySignedOut(false);
    setAccount(null);
    setSession({ authenticated: false, wasDeleted: false });
    notifyAccountChange();
    broadcastAuthEvent("logout");
  }, []);

  const deleteAccount = useCallback(() => {
    const email = readAccount()?.email;
    if (email) removeRememberedProfile(email);
    applySignedOut(true);
    setAccount(null);
    setSession({ authenticated: false, wasDeleted: true });
    notifyAccountChange();
    broadcastAuthEvent("deleted");
  }, []);

  const value = useMemo<AccountContextValue>(() => ({
    account,
    authenticated: session.authenticated,
    wasDeleted: session.wasDeleted,
    updateAccount,
    createAccount,
    signIn,
    signInWithSession,
    logOut,
    deleteAccount,
  }), [account, session, updateAccount, createAccount, signIn, signInWithSession, logOut, deleteAccount]);

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}
