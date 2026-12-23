import type { DeviceSnapshot } from "../types.ts";
import type {
  BackendDevice,
  FirmwareRelease,
  LatestReading,
  Reading,
  RegisteredDevice,
  SoilAlert,
} from "../lib/defaults.ts";
import { SESSION_TOKEN_KEY } from "../lib/authSync.ts";

const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) || "http://localhost:5000";
const baseUrl: string = configuredBaseUrl.trim().replace(/\/+$/, "");

export function getApiBaseUrl(): string {
  return baseUrl;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    localStorage.setItem(SESSION_TOKEN_KEY, token);
  } catch {
    // storage unavailable
  }
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getStoredToken();
  return token ? { ...extra, Authorization: "Bearer " + token } : extra;
}

async function request(path: string): Promise<unknown> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(baseUrl + path, {
      headers: authHeaders(),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error("Request failed: " + response.status);
    }
    return await response.json();
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchHealth(): Promise<{ ok: boolean; status: string }> {
  try {
    const data = (await request("/")) as { status?: string };
    return { ok: data.status === "ON", status: data.status || "OFF" };
  } catch {
    return { ok: false, status: "OFF" };
  }
}

export async function fetchDevices(): Promise<BackendDevice[]> {
  const data = (await request("/device")) as { success?: boolean; data?: BackendDevice[] };
  return Array.isArray(data.data) ? data.data : [];
}

export async function fetchLatestReadings(): Promise<LatestReading[]> {
  const data = (await request("/soil/latest")) as { success?: boolean; data?: LatestReading[] };
  return Array.isArray(data.data) ? data.data : [];
}

export async function fetchAlerts(limit: number = 20): Promise<SoilAlert[]> {
  const data = (await request("/soil/alerts?limit=" + limit)) as { success?: boolean; data?: SoilAlert[] };
  return Array.isArray(data.data) ? data.data : [];
}

export async function fetchReadings(deviceId: string, limit: number = 50): Promise<Reading[]> {
  const data = (await request("/soil/readings/" + encodeURIComponent(deviceId) + "?limit=" + limit)) as { success?: boolean; data?: Reading[] };
  return Array.isArray(data.data) ? data.data : [];
}

export async function fetchSnapshot(deviceId: string): Promise<DeviceSnapshot> {
  const data = (await request("/soil/snapshot/" + encodeURIComponent(deviceId))) as {
    success?: boolean;
    data?: DeviceSnapshot;
  };
  if (!data.data) throw new Error("Snapshot unavailable for " + deviceId);
  return data.data;
}

export interface DeviceCommandResult {
  success: boolean;
  cmdId: string;
  device_id: string;
  action: string;
  state: string | null;
}

export interface DeviceStreamEvent {
  type: "ready" | "update" | "telemetry" | "status" | "command" | "ack";
  payload: Record<string, unknown>;
}

async function postRequest(path: string, body: unknown): Promise<unknown> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(baseUrl + path, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error("Request failed: " + response.status);
    }
    return await response.json();
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function sendDeviceCommand(
  deviceId: string,
  command: { state?: "ON" | "OFF"; mode?: "AUTO" | "MANUAL" },
): Promise<DeviceCommandResult> {
  const data = (await postRequest(
    "/device/status/" + encodeURIComponent(deviceId),
    command,
  )) as DeviceCommandResult & { success?: boolean };
  if (!data.success || !data.cmdId) throw new Error("Command was not accepted");
  return data;
}

export async function setPumpState(
  deviceId: string,
  state: "ON" | "OFF",
): Promise<DeviceCommandResult> {
  return await sendDeviceCommand(deviceId, { state });
}

export function subscribeToDeviceEvents(
  deviceId: string,
  onEvent: (event: DeviceStreamEvent) => void,
): () => void {
  if (typeof EventSource === "undefined") return () => {};

  let cancelled = false;
  let retryTimer: number | undefined;
  let stream: EventSource | null = null;
  const types: DeviceStreamEvent["type"][] = [
    "ready",
    "update",
    "telemetry",
    "status",
    "command",
    "ack",
  ];

  const connect = () => {
    if (cancelled) return;
    stream = new EventSource(baseUrl + "/device/stream/" + encodeURIComponent(deviceId));
    for (const type of types) {
      stream.addEventListener(type, (message) => {
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse((message as MessageEvent).data) as Record<string, unknown>;
        } catch {
          payload = {};
        }
        onEvent({ type, payload });
      });
    }
    stream.addEventListener("error", () => {
      stream?.close();
      stream = null;
      if (cancelled) return;
      retryTimer = window.setTimeout(connect, 5000);
    });
  };

  connect();

  return () => {
    cancelled = true;
    if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    stream?.close();
    stream = null;
  };
}

export function subscribeToSnapshot(
  deviceId: string,
  onUpdate: () => void,
): () => void {
  return subscribeToDeviceEvents(deviceId, () => onUpdate());
}

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  provider?: string;
  role?: string;
  tokenVersion?: number;
}

export interface AuthProviders {
  github: boolean;
  google: boolean;
  emailCode: boolean;
  password?: boolean;
}

async function getSessionToken(): Promise<string> {
  const stored = getStoredToken();
  if (stored) return stored;
  throw new Error("Sign in required");
}

export async function fetchSessionUser(): Promise<SessionUser> {
  return await fetchMe();
}

export function clearSessionToken(): void {
  try {
    localStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // storage unavailable
  }
}

export function getAuthStartUrl(
  provider: "github" | "google",
  loginHint?: string,
): string {
  const url = new URL(`${baseUrl}/api/auth/${provider}`);
  if (loginHint) url.searchParams.set("login_hint", loginHint);
  return url.toString();
}

export async function fetchAuthProviders(): Promise<AuthProviders> {
  const data = (await request("/api/auth/providers")) as {
    success?: boolean;
    providers?: AuthProviders;
  };
  return {
    github: Boolean(data.providers?.github),
    google: Boolean(data.providers?.google),
    emailCode: Boolean(data.providers?.emailCode),
    password: data.providers?.password !== false,
  };
}

export async function registerPasswordAccount(
  email: string,
  password: string,
  fullName?: string,
): Promise<{ token: string; user: SessionUser }> {
  const data = (await postRequest("/api/auth/password/register", {
    email: email.trim().toLowerCase(),
    password,
    fullName: fullName?.trim() || "",
  })) as { success?: boolean; token?: string; user?: SessionUser; message?: string };
  if (!data.token || !data.user) {
    throw new Error(data.message || "Registration failed");
  }
  setStoredToken(data.token);
  return { token: data.token, user: data.user };
}

export async function loginPasswordAccount(
  email: string,
  password: string,
): Promise<{ token: string; user: SessionUser }> {
  const data = (await postRequest("/api/auth/password/login", {
    email: email.trim().toLowerCase(),
    password,
  })) as { success?: boolean; token?: string; user?: SessionUser; message?: string };
  if (!data.token || !data.user) {
    throw new Error(data.message || "Sign-in failed");
  }
  setStoredToken(data.token);
  return { token: data.token, user: data.user };
}

export async function requestEmailSignInCode(email: string): Promise<{
  delivered: boolean;
  devCode: string | null;
  expiresInMinutes: number;
}> {
  const data = (await postRequest("/api/auth/email/request-code", {
    email: email.trim().toLowerCase(),
  })) as {
    success?: boolean;
    delivered?: boolean;
    devCode?: string | null;
    expiresInMinutes?: number;
  };
  return {
    delivered: Boolean(data.delivered),
    devCode: data.devCode || null,
    expiresInMinutes: Number(data.expiresInMinutes || 10),
  };
}

export async function verifyEmailSignInCode(
  email: string,
  code: string,
  fullName?: string,
): Promise<{ token: string; user: SessionUser }> {
  const data = (await postRequest("/api/auth/email/verify-code", {
    email: email.trim().toLowerCase(),
    code: code.trim(),
    fullName: fullName?.trim() || "",
  })) as { success?: boolean; token?: string; user?: SessionUser; message?: string };
  if (!data.token || !data.user) {
    throw new Error(data.message || "Code verification failed");
  }
  setStoredToken(data.token);
  return { token: data.token, user: data.user };
}

export async function fetchMe(): Promise<SessionUser> {
  const response = await apiRequest("/api/auth/me", { headers: authHeaders() });
  const data = (await response.json()) as { success?: boolean; user?: SessionUser };
  if (!response.ok || !data.user) throw new Error("Session unavailable");
  return data.user;
}

export async function logoutAllSessions(): Promise<void> {
  const response = await apiRequest("/api/auth/logout-all", {
    method: "POST",
    headers: authHeaders(),
  });
  if (!response.ok) throw new Error("Failed to sign out all sessions");
}

async function apiRequest(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  try {
    return await fetch(baseUrl + path, {
      ...options,
      headers: authHeaders(options.headers as Record<string, string> | undefined),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchFirmwareLatest(): Promise<FirmwareRelease> {
  const response = await apiRequest("/api/firmware/latest", {
    headers: { "Cache-Control": "no-cache" },
  });
  if (response.status === 404) {
    throw new Error("No active firmware release");
  }
  if (!response.ok) throw new Error("Firmware manifest unavailable: " + response.status);
  const data = (await response.json()) as Partial<FirmwareRelease> & {
    downloadUrl?: string;
  };
  const downloadUrl = data.downloadUrl || "/api/firmware/latest.bin";
  if (!data.version || !data.sha256) {
    throw new Error("Firmware manifest unavailable");
  }
  return {
    ...(data as FirmwareRelease),
    downloadUrl,
    blobUrl: data.blobUrl || baseUrl + downloadUrl,
  };
}

export function getFirmwareDownloadUrl(): string {
  return baseUrl + "/api/firmware/latest.bin";
}

export async function fetchFirmwareBinary(): Promise<ArrayBuffer> {
  const response = await apiRequest("/api/firmware/latest.bin", {
    credentials: "include",
    headers: { "Cache-Control": "no-cache" },
  });
  if (!response.ok) throw new Error("Firmware download failed: " + response.status);
  return await response.arrayBuffer();
}

export interface FirmwareReleaseAdmin extends FirmwareRelease {
  id: number;
  status?: string;
  isActive?: boolean;
  originalName?: string | null;
  uploadedBy?: string | null;
  confirmedAt?: string | null;
  createdAt?: string | null;
}

export async function fetchFirmwareReleasesAdmin(): Promise<FirmwareReleaseAdmin[]> {
  const response = await apiRequest("/api/firmware/releases");
  const data = (await response.json()) as { success?: boolean; data?: FirmwareReleaseAdmin[]; message?: string };
  if (!response.ok || !data.data) throw new Error(data.message || "Failed to load firmware releases");
  return data.data;
}

export async function uploadFirmwareRelease(file: File, version: string, patchNotes = ""): Promise<any> {
  const body = await file.arrayBuffer();
  const response = await apiRequest(`/api/firmware/upload?version=${encodeURIComponent(version)}&filename=${encodeURIComponent(file.name)}&patchNotes=${encodeURIComponent(patchNotes)}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Firmware upload failed");
  return data;
}

export async function confirmFirmwareRelease(id: number): Promise<any> {
  const response = await apiRequest(`/api/firmware/${id}/confirm`, { method: "POST" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Confirm failed");
  return data;
}

export async function rollbackFirmwareRelease(): Promise<any> {
  const response = await apiRequest(`/api/firmware/rollback`, { method: "POST" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Rollback failed");
  return data;
}

export async function deleteFirmwareBackup(id: number): Promise<any> {
  const response = await apiRequest(`/api/firmware/backup/${id}`, { method: "DELETE" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Delete backup failed");
  return data;
}


export async function fetchDeviceByMac(mac: string): Promise<RegisteredDevice | null> {
  const response = await apiRequest("/api/devices/by-mac/" + encodeURIComponent(mac));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Device lookup failed: " + response.status);
  const data = (await response.json()) as {
    success?: boolean;
    data?: RegisteredDevice;
    owner?: { id: string | null; name: string | null };
  };
  if (!data.data) return null;
  return { ...data.data, owner: data.owner };
}

export async function registerOwnedDevice(payload: {
  macAddress: string;
  deviceName: string;
  locationLabel: string;
  firmwareVersion?: string;
  chipModel?: string;
}): Promise<BackendDevice> {
  const token = await getSessionToken();
  const response = await apiRequest("/api/devices/register", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(payload),
  });
  const data = (await response.json()) as {
    success?: boolean;
    data?: BackendDevice;
    message?: string;
  };
  if (!response.ok || !data.data) {
    throw new Error(data.message || "Device registration failed");
  }
  return data.data;
}

export async function updateDeviceConfig(
  mac: string,
  config: { deviceName: string; locationLabel: string },
): Promise<BackendDevice> {
  const token = await getSessionToken();
  const response = await apiRequest(
    "/api/devices/" + encodeURIComponent(mac) + "/config",
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(config),
    },
  );
  const data = (await response.json()) as {
    success?: boolean;
    data?: BackendDevice;
    message?: string;
  };
  if (!response.ok || !data.data) {
    throw new Error(data.message || "Device config update failed");
  }
  return data.data;
}

export interface NotificationItem {
  id: number;
  userId: string;
  deviceMac?: string | null;
  type: "pump_on" | "pump_off" | "firmware_update" | "device_offline" | "system_alert" | string;
  severity: "info" | "success" | "warning" | "critical" | string;
  title: string;
  message: string;
  metadata?: Record<string, unknown> | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  notifyPumpEvents: boolean;
  notifyFirmwareUpdates: boolean;
}

export async function fetchNotifications(params: { unreadOnly?: boolean; limit?: number; offset?: number } = {}): Promise<{ items: NotificationItem[]; unreadCount: number; total: number }> {
  const q = new URLSearchParams();
  if (params.unreadOnly) q.set("unreadOnly", "true");
  if (params.limit) q.set("limit", String(params.limit));
  if (params.offset) q.set("offset", String(params.offset));
  const response = await apiRequest(`/api/notifications${q.toString() ? `?${q}` : ""}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to load notifications");
  return { items: (data as any).items || [], unreadCount: Number((data as any).unreadCount || 0), total: Number((data as any).total || 0) };
}

export async function markNotificationRead(id: number): Promise<void> {
  const response = await apiRequest(`/api/notifications/${id}/read`, { method: "PATCH" });
  if (!response.ok) throw new Error("Failed to mark notification read");
}

export async function markAllNotificationsRead(): Promise<void> {
  const response = await apiRequest(`/api/notifications/read-all`, { method: "PATCH" });
  if (!response.ok) throw new Error("Failed to mark notifications read");
}

export async function fetchNotificationPreferences(): Promise<NotificationPreferences> {
  const response = await apiRequest(`/api/notifications/preferences`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to load preferences");
  return (data as any).preferences;
}

export async function updateNotificationPreferences(patch: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
  const response = await apiRequest(`/api/notifications/preferences`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to update preferences");
  return (data as any).preferences;
}

export function subscribeToNotificationStream(onEvent: (event: { type: string; payload: any }) => void): () => void {
  if (typeof EventSource === "undefined") return () => {};
  let cancelled = false;
  let retry: number | undefined;
  let es: EventSource | null = null;
  const token = getStoredToken();
  const connect = () => {
    if (cancelled) return;
    // EventSource cannot set headers; pass token as query for stream auth.
    const url = new URL(baseUrl + "/api/notifications/stream");
    if (token) url.searchParams.set("token", token);
    es = new EventSource(url.toString());
    es.addEventListener("notification:new", (msg) => {
      try { onEvent({ type: "notification:new", payload: JSON.parse((msg as MessageEvent).data) }); } catch {}
    });
    es.onerror = () => {
      es?.close(); es = null;
      if (!cancelled) retry = window.setTimeout(connect, 5000);
    };
  };
  connect();
  return () => { cancelled = true; if (retry) window.clearTimeout(retry); es?.close(); };
}

export interface AdminOverview {
  generatedAt: string;
  users: { total: number; activeSessions: number; signups24h: number; signups7d: number; providerBreakdown: Record<string, number> };
  health: { uptimeSeconds: number; memory: { rssMb: number; heapUsedMb: number; heapTotalMb: number }; cpuLoad: number[]; requestRatePerMin: number; avgResponseMs: number; errorRate24h: number; status4xx24h: number; status5xx24h: number; requests24h: number };
  usage: { totalDevices: number; activeDevices24h: number; firmwareDownloads: number; notifications24h: number; activeFirmware: any; backupFirmware: any };
  database: { connected: boolean; latencyMs: number | null; sizeMb: number; tables: { name: string; rows: number; sizeMb: number }[] };
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  const response = await apiRequest("/api/admin/overview");
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to load admin overview");
  return (data as any).data;
}

export async function fetchAdminFailures(params: { limit?: number; offset?: number } = {}): Promise<{ apiErrors: any[]; auditFailures: any[] }> {
  const q = new URLSearchParams();
  if (params.limit) q.set("limit", String(params.limit));
  if (params.offset) q.set("offset", String(params.offset));
  const response = await apiRequest(`/api/admin/failures${q.toString() ? `?${q}` : ""}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to load failures");
  return { apiErrors: (data as any).apiErrors || [], auditFailures: (data as any).auditFailures || [] };
}

export async function fetchAdminAuditLogs(params: { limit?: number; offset?: number; action?: string; status?: string } = {}): Promise<any[]> {
  const q = new URLSearchParams();
  if (params.limit) q.set("limit", String(params.limit));
  if (params.offset) q.set("offset", String(params.offset));
  if (params.action) q.set("action", params.action);
  if (params.status) q.set("status", params.status);
  const response = await apiRequest(`/api/admin/audit-logs${q.toString() ? `?${q}` : ""}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to load audit logs");
  return (data as any).items || [];
}

export async function fetchAdminUsers(params: { limit?: number; offset?: number; q?: string } = {}): Promise<{ items: any[]; total: number }> {
  const q = new URLSearchParams();
  if (params.limit) q.set("limit", String(params.limit));
  if (params.offset) q.set("offset", String(params.offset));
  if (params.q) q.set("q", params.q);
  const response = await apiRequest(`/api/admin/users${q.toString() ? `?${q}` : ""}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to load users");
  return { items: (data as any).items || [], total: Number((data as any).total || 0) };
}

export async function fetchAdminNotificationStats(): Promise<{ delivered24h: number; emailDeliveryFailures24h: number }> {
  const response = await apiRequest(`/api/admin/notifications/stats`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to load notification stats");
  return { delivered24h: Number((data as any).delivered24h || 0), emailDeliveryFailures24h: Number((data as any).emailDeliveryFailures24h || 0) };
}

export async function sendAdminTestNotification(userId?: string, message?: string): Promise<void> {
  const response = await apiRequest(`/api/admin/notifications/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, message }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "Failed to send test notification");
}
