import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceSnapshot } from "../types.ts";
import { emptySnapshot, type BackendDevice } from "../lib/defaults.ts";
import {
  fetchDevices,
  fetchLatestReadings,
  fetchSnapshot,
  subscribeToDeviceEvents,
  type DeviceStreamEvent,
} from "../services/api.ts";

export type { BackendDevice } from "../lib/defaults.ts";

function devicesFromReadings(
  readings: { device_id: string; device_name: string | null; mode: string; created_at: string }[],
): BackendDevice[] {
  const seen = new Set<string>();
  const rows: BackendDevice[] = [];
  for (const reading of readings) {
    if (seen.has(reading.device_id)) continue;
    seen.add(reading.device_id);
    rows.push({
      device_id: reading.device_id,
      device_name: reading.device_name || reading.device_id,
      ip_address: null,
      operating_mode: reading.mode,
      pump_state: "UNKNOWN",
      location: null,
      status: "active",
      registered_at: reading.created_at,
    });
  }
  return rows;
}

export function useDeviceSnapshot() {
  const [devices, setDevices] = useState<BackendDevice[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [snapshot, setSnapshot] = useState<DeviceSnapshot>(() => emptySnapshot(""));
  const [now, setNow] = useState(() => Date.now());
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<DeviceStreamEvent | null>(null);
  const refreshRef = useRef<() => void>(() => {});

  const deviceId = selectedId || devices[0]?.device_id || "";
  const visibleSnapshot =
    snapshot.telemetry.deviceId === deviceId
      ? snapshot
      : emptySnapshot(deviceId);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [registered, latest] = await Promise.all([
          fetchDevices(),
          fetchLatestReadings(),
        ]);
        if (cancelled) return;
        setDevices(registered.length > 0 ? registered : devicesFromReadings(latest));
      } catch {
        if (!cancelled) setDevices([]);
      }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 10000);
    window.addEventListener("agrisense-device-change", load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("agrisense-device-change", load);
    };
  }, []);

  useEffect(() => {
    if (!deviceId) return;

    let cancelled = false;
    const refresh = async () => {
      try {
        const next = await fetchSnapshot(deviceId);
        if (cancelled) return;
        setSnapshot(next);
        setConnected(true);
      } catch {
        if (cancelled) return;
        setConnected(false);
        setSnapshot((previous) =>
          previous.telemetry.deviceId === deviceId
            ? {
                ...previous,
                online: false,
                controlReason: "Backend unavailable — showing the last database reading.",
              }
            : emptySnapshot(deviceId, "Backend unavailable"),
        );
      }
    };

    refreshRef.current = refresh;
    void refresh();
    const unsubscribe = subscribeToDeviceEvents(deviceId, (event) => {
      setLastEvent(event);
      void refresh();
    });
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    window.addEventListener("online", refresh);

    return () => {
      cancelled = true;
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
    };
  }, [deviceId]);

  const refreshSnapshot = useCallback(() => {
    refreshRef.current();
  }, []);

  return {
    devices,
    deviceId,
    selectDevice: setSelectedId,
    snapshot: visibleSnapshot,
    now,
    connected,
    lastEvent,
    refreshSnapshot,
  };
}
