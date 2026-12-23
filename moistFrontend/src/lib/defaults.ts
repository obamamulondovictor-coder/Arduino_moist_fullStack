import type { DeviceSnapshot, IrrigationSettings } from "../types.ts";

export interface BackendDevice {
  device_id: string;
  mac_address?: string | null;
  device_name: string;
  ip_address: string | null;
  operating_mode: string;
  pump_state: string;
  location: string | null;
  location_label?: string | null;
  owner_user_id?: string | null;
  owner_name?: string | null;
  firmware_version?: string | null;
  last_seen?: string | null;
  last_seen_at?: string | null;
  status: string;
  registered_at: string;
}

export interface FirmwareRelease {
  version: string;
  channel?: string;
  blobUrl: string;
  downloadUrl?: string;
  sha256: string;
  sizeBytes?: number;
  minFlashMB: number;
  supportedChip: string;
}

export interface RegisteredDevice extends BackendDevice {
  owner?: { id: string | null; name: string | null };
}

export interface LatestReading {
  id: number;
  device_id: string;
  device_name: string | null;
  moisture: number;
  temperature: number;
  mode: string;
  created_at: string;
}

export interface Reading {
  id: number;
  device_id: string;
  moisture: number;
  temperature: number;
  mode: string;
  created_at: string;
}

export interface SoilAlert {
  id: number;
  device_id: string;
  device_name: string | null;
  moisture_level: number;
  alert_message: string;
  created_at: string;
}

export const DEFAULT_SETTINGS: IrrigationSettings = {
  startThreshold: 30,
  stopThreshold: 45,
  maxRuntimeSeconds: 90,
  cooldownSeconds: 60,
  minTankLevel: 12,
  staleAfterSeconds: 30,
};

export function emptySnapshot(deviceId: string, deviceName = "No device selected"): DeviceSnapshot {
  return {
    telemetry: {
      deviceId,
      soilMoisture: null,
      airTemperature: null,
      airHumidity: null,
      tankLevel: null,
      sensorValid: false,
      signalStrength: 0,
      timestamp: Date.now(),
    },
    pumpStatus: "UNKNOWN",
    mode: "AUTO",
    online: false,
    pumpStartedAt: null,
    cooldownUntil: null,
    fault: null,
    faultAt: null,
    settings: { ...DEFAULT_SETTINGS },
    alerts: [],
    events: [],
    history: [],
    lastSync: null,
    controlReason: "Waiting for device telemetry",
    firmware: "--",
    deviceName,
  };
}
