export const AUTH_CHANNEL = "auth";
export const AUTH_SYNC_KEY = "agrisense-auth-sync";
export const SESSION_TOKEN_KEY = "agrisense-session-token";

export type AuthEventType =
  | "login"
  | "logout"
  | "deleted"
  | "account-updated"
  | "session-revoked";

export interface AuthEvent {
  type: AuthEventType;
  tabId: string;
  at: number;
}

const TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) channel = new BroadcastChannel(AUTH_CHANNEL);
  return channel;
}

export function broadcastAuthEvent(type: AuthEventType): void {
  const event: AuthEvent = { type, tabId: TAB_ID, at: Date.now() };
  try {
    getChannel()?.postMessage(event);
  } catch {
    // fall through to storage sync
  }
  try {
    localStorage.setItem(AUTH_SYNC_KEY, JSON.stringify(event));
  } catch {
    // storage unavailable
  }
}

export function subscribeAuthEvents(handler: (event: AuthEvent) => void): () => void {
  const active = getChannel();
  const onMessage = (message: MessageEvent<AuthEvent>) => {
    const event = message.data;
    if (!event || event.tabId === TAB_ID || !event.type) return;
    handler(event);
  };
  const onStorage = (storageEvent: StorageEvent) => {
    if (storageEvent.key !== AUTH_SYNC_KEY || !storageEvent.newValue) return;
    try {
      const event = JSON.parse(storageEvent.newValue) as AuthEvent;
      if (!event || event.tabId === TAB_ID || !event.type) return;
      handler(event);
    } catch {
      // ignore malformed sync payload
    }
  };

  if (active) active.addEventListener("message", onMessage);
  window.addEventListener("storage", onStorage);

  return () => {
    if (active) active.removeEventListener("message", onMessage);
    window.removeEventListener("storage", onStorage);
  };
}

export function closeAuthChannel(): void {
  channel?.close();
  channel = null;
}
