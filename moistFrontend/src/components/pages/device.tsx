import { useEffect, useState } from "react";
import { fetchDevices, fetchLatestReadings } from "../../services/api";
import type { BackendDevice, LatestReading } from "../../lib/defaults.ts";

export default function DevicePage() {
  const [devices, setDevices] = useState<BackendDevice[]>([]);
  const [latest, setLatest] = useState<LatestReading[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");

  useEffect(() => {
    let cancelled: boolean = false;
    const load = async (): Promise<void> => {
      try {
        const [d, l] = await Promise.all([fetchDevices(), fetchLatestReadings()]);
        if (cancelled) return;
        setDevices(d);
        setLatest(l);
        setError("");
      } catch {
        if (!cancelled) setError("Unable to load devices from backend");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    const start: number = window.setTimeout(() => { void load(); }, 0);
    const timer: number = window.setInterval(() => { void load(); }, 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, []);

  const latestByDevice: { [key: string]: LatestReading } = {};
  latest.forEach((r: LatestReading) => {
    latestByDevice[r.device_id] = r;
  });

  const onlineCount: number = devices.filter((d: BackendDevice) => d.status === "active").length;
  const offlineCount: number = Math.max(0, devices.length - onlineCount);

  return (
    <div className="w-full min-w-0 p-1 md:p-2 text-[var(--text)]">
      <div className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold text-[var(--text)]">Device Management</h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">Manage connected ESP32 devices and irrigation controllers.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-4">
          <p className="text-xs text-[var(--text-muted)]">Total Devices</p>
          <p className="text-2xl font-bold mt-2">{devices.length}</p>
        </div>
        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-4">
          <p className="text-xs text-[var(--text-muted)]">Active</p>
          <p className="text-2xl font-bold mt-2 text-[var(--accent)]">{onlineCount}</p>
        </div>
        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-4">
          <p className="text-xs text-[var(--text-muted)]">Inactive</p>
          <p className="text-2xl font-bold mt-2 text-[var(--danger)]">{offlineCount}</p>
        </div>
      </div>

      <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-lg font-semibold">Registered Devices</h2>
          <span className="text-xs text-[var(--text-soft)]">Auto-refresh 5s</span>
        </div>
        {error ? <p className="text-sm text-[var(--danger)] mb-3">{error}</p> : null}
        {loading ? <p className="text-sm text-[var(--text-muted)]">Loading devices...</p> : null}
        {!loading && devices.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-soft)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--text)]">No devices registered yet</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">Connected ESP32 nodes will appear here once they report telemetry.</p>
          </div>
        ) : null}
        {devices.length > 0 ? (
          <div className="w-full min-w-0 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--text-muted)] border-b border-[var(--border)]">
                  <th className="py-3 pr-3 whitespace-nowrap">Device ID</th>
                  <th className="py-3 pr-3 whitespace-nowrap">Name</th>
                  <th className="py-3 pr-3 whitespace-nowrap">Owner</th>
                  <th className="py-3 pr-3 whitespace-nowrap">Location</th>
                  <th className="py-3 pr-3 whitespace-nowrap">Status</th>
                  <th className="py-3 pr-3 whitespace-nowrap">Moisture</th>
                  <th className="py-3 pr-3 whitespace-nowrap">Pump</th>
                  <th className="py-3 pr-3 whitespace-nowrap">Last Reading</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((device: BackendDevice) => {
                  const reading: LatestReading | undefined = latestByDevice[device.device_id];
                  return (
                    <tr key={device.device_id} className="border-b border-[var(--border)] last:border-0">
                      <td className="py-3 pr-3 font-medium whitespace-nowrap">{device.device_id}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{device.device_name || "-"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{device.owner_name || device.owner_user_id || "-"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{device.location_label || device.location || "-"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <span className={device.status === "active" ? "text-[var(--accent)]" : "text-[var(--danger)]"}>{device.status}</span>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">{reading ? Number(reading.moisture).toFixed(1) + "%" : "--"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{device.pump_state || "--"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap text-[var(--text-muted)]">{reading ? new Date(reading.created_at).toLocaleString() : "--"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </div>
  );
}
