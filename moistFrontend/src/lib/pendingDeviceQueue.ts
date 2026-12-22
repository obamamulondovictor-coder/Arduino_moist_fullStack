const PENDING_KEY = "agrisense-pending-device-registrations";

export interface PendingRegistration {
  macAddress: string;
  deviceName: string;
  locationLabel: string;
  firmwareVersion?: string;
  chipModel?: string;
}

export function readPendingRegistrations(): PendingRegistration[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const parsed = JSON.parse(raw || "[]") as PendingRegistration[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueuePendingRegistration(item: PendingRegistration): void {
  const pending = readPendingRegistrations().filter(
    (entry) => entry.macAddress.toUpperCase() !== item.macAddress.toUpperCase(),
  );
  localStorage.setItem(PENDING_KEY, JSON.stringify([...pending, item]));
}

export function removePendingRegistration(macAddress: string): void {
  const pending = readPendingRegistrations().filter(
    (entry) => entry.macAddress.toUpperCase() !== macAddress.toUpperCase(),
  );
  localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
}
