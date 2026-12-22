import { createContext, useContext } from "react";
import type { Account } from "../lib/account";
import type { SessionUser } from "../services/api";

export interface AccountContextValue {
  account: Account | null;
  authenticated: boolean;
  wasDeleted: boolean;
  updateAccount: (patch: Partial<Account>) => void;
  createAccount: (details: Partial<Account>) => void;
  signIn: () => void;
  signInWithSession: (user: SessionUser) => void;
  logOut: () => void;
  deleteAccount: () => void;
}

export const AccountContext = createContext<AccountContextValue | undefined>(undefined);

export function useAccount(): AccountContextValue {
  const context = useContext(AccountContext);
  if (!context) {
    throw new Error("useAccount must be used within an AccountProvider");
  }
  return context;
}
