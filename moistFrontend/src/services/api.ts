import type { DeviceSnapshot } from "../types.ts";
import type {
  BackendDevice,
  FirmwareRelease,
  LatestReading,
  Reading,
  RegisteredDevice,
  SoilAlert,
} from "../lib/defaults.ts";

const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) || "http://localhost:5000";
const baseUrl: string = configuredBaseUrl.trim().replace(/\/+$/, "");

export function getApiBaseUrl(): string {
  return baseUrl;
}

async function request(path: string): Promise<unknown> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(baseUrl + path, { signal: controller.signal });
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
      headers: { "Content-Type": "application/json" },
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
}

let cachedToken: string | null = null;
let cachedTokenEmail: string | null = null;

async function getSessionToken(account: { email: string; fullName: string }): Promise<string> {
  const email = account.email.trim().toLowerCase();
  if (cachedToken && cachedTokenEmail === email) return cachedToken;
  const data = (await postRequest("/api/auth/session", {
    email,
    fullName: account.fullName,
  })) as { success?: boolean; token?: string };
  if (!data.token) throw new Error("Session token unavailable");
  cachedToken = data.token;
  cachedTokenEmail = email;
  return data.token;
}

export async function fetchSessionUser(account: {
  email: string;
  fullName: string;
}): Promise<SessionUser> {
  const data = (await postRequest("/api/auth/session", {
    email: account.email.trim().toLowerCase(),
    fullName: account.fullName,
  })) as { success?: boolean; token?: string; user?: SessionUser };
  if (!data.user || !data.token) throw new Error("Session unavailable");
  cachedToken = data.token;
  cachedTokenEmail = account.email.trim().toLowerCase();
  return data.user;
}

export function clearSessionToken(): void {
  cachedToken = null;
  cachedTokenEmail = null;
}

async function apiRequest(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  try {
    return await fetch(baseUrl + path, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchFirmwareLatest(): Promise<FirmwareRelease> {
  const data = (await request("/api/firmware/latest")) as Partial<FirmwareRelease>;
  if (!data.version || !data.blobUrl || !data.sha256) {
    throw new Error("Firmware manifest unavailable");
  }
  return data as FirmwareRelease;
}

export function getFirmwareDownloadUrl(): string {
  return baseUrl + "/api/firmware/download";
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

export async function registerOwnedDevice(
  account: { email: string; fullName: string },
  payload: {
    macAddress: string;
    deviceName: string;
    locationLabel: string;
    firmwareVersion?: string;
    chipModel?: string;
  },
): Promise<BackendDevice> {
  const token = await getSessionToken(account);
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
  account: { email: string; fullName: string },
  mac: string,
  config: { deviceName: string; locationLabel: string },
): Promise<BackendDevice> {
  const token = await getSessionToken(account);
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
