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
import { AccountContext, type AccountContextValue } from "./accountContext";
import { clearSessionToken } from "../services/api";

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

export default function AccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(() => readAccount());
  const [session, setSession] = useState(() => readSession());

  useEffect(() => {
    const sync = () => {
      setAccount(readAccount());
      setSession(readSession());
    };
    window.addEventListener("storage", sync);
    window.addEventListener(ACCOUNT_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(ACCOUNT_EVENT, sync);
    };
  }, []);

  const updateAccount = useCallback((patch: Partial<Account>) => {
    setAccount((previous) => {
      const base = previous ?? { ...DEFAULT_ACCOUNT };
      const next: Account = { ...base, ...patch };
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
      return next;
    });
    notifyAccountChange();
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
  }, []);

  const signIn = useCallback(() => {
    const active = readAccount() ?? { ...DEFAULT_ACCOUNT };
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(active));
    localStorage.setItem(SESSION_KEY, "active");
    setAccount(active);
    setSession({ authenticated: true, wasDeleted: false });
    notifyAccountChange();
  }, []);

  const logOut = useCallback(() => {
    clearSessionToken();
    localStorage.setItem(SESSION_KEY, "signed-out");
    setSession({ authenticated: false, wasDeleted: false });
    notifyAccountChange();
  }, []);

  const deleteAccount = useCallback(() => {
    clearSessionToken();
    localStorage.removeItem(ACCOUNT_KEY);
    localStorage.setItem(SESSION_KEY, "deleted");
    clearRelatedKeys();
    setAccount(null);
    setSession({ authenticated: false, wasDeleted: true });
    notifyAccountChange();
  }, []);

  const value = useMemo<AccountContextValue>(() => ({
    account,
    authenticated: session.authenticated,
    wasDeleted: session.wasDeleted,
    updateAccount,
    createAccount,
    signIn,
    logOut,
    deleteAccount,
  }), [account, session, updateAccount, createAccount, signIn, logOut, deleteAccount]);

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}
