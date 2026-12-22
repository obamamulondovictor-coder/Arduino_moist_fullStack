import { useEffect, useState } from "react";
import LineChart from "../chartComp";
import { useDeviceSnapshot } from "../../hooks/useDeviceSnapshot";
import { fetchDevices, fetchReadings } from "../../services/api";
import type { BackendDevice, Reading } from "../../lib/defaults.ts";

export default function AnalyticsPage() {
  const [range, setRange] = useState<string>("days");
  const [devices, setDevices] = useState<BackendDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<string>("");
  const [readings, setReadings] = useState<Reading[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");
  const { deviceId } = useDeviceSnapshot();
  const activeDevice = selectedDevice || deviceId;

  useEffect(() => {
    let cancelled: boolean = false;
    const run = async (): Promise<void> => {
      try {
        const [d, r] = await Promise.all([
          fetchDevices(),
          activeDevice ? fetchReadings(activeDevice, 200) : Promise.resolve([] as Reading[]),
        ]);
        if (cancelled) return;
        setDevices(d);
        setReadings(r);
        setError("");
      } catch {
        if (!cancelled) setError("Unable to load readings from backend");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    const timer: number = window.setInterval(() => { void run(); }, 8000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeDevice]);

  const avgMoisture: string = readings.length
    ? (readings.reduce((sum: number, r: Reading) => sum + Number(r.moisture || 0), 0) / readings.length).toFixed(1) + "%"
    : "--";
  const avgTemp: string = readings.length
    ? (readings.reduce((sum: number, r: Reading) => sum + Number(r.temperature || 0), 0) / readings.length).toFixed(1) + "°C"
    : "--";
  const latest: Reading | null = readings.length ? readings[0] : null;

  const cards: { label: string; value: string; note: string }[] = [
    { label: "Average Moisture", value: avgMoisture, note: "Selected device" },
    { label: "Average Temperature", value: avgTemp, note: "Selected device" },
    { label: "Readings Count", value: String(readings.length), note: "Latest records" },
    { label: "Latest Moisture", value: latest ? Number(latest.moisture).toFixed(1) + "%" : "--", note: latest ? new Date(latest.created_at).toLocaleString() : "No data" },
  ];

  return (
    <div className="w-full min-w-0 text-[var(--text)]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold">Analytics & Reports</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">Real-time soil moisture trends and readings from backend.</p>
        </div>
        <div className="min-w-0 w-full sm:w-auto">
          <label className="block text-xs text-[var(--text-muted)] mb-1">Device</label>
          <select
            value={activeDevice}
            onChange={(e) => setSelectedDevice(e.target.value)}
            className="w-full sm:w-64 max-w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
          >
            {devices.length === 0 ? <option value="">No devices</option> : null}
            {devices.map((d: BackendDevice) => (
              <option key={d.device_id} value={d.device_id} className="text-black">
                {[d.device_name || d.device_id, d.owner_name || d.owner_user_id, d.location_label || d.location]
                  .filter(Boolean)
                  .join(" · ")}
              </option>
            ))}
          </select>
        </div>
      </div>

      {(() => {
        const selected = devices.find((d: BackendDevice) => d.device_id === activeDevice);
        if (!selected) return null;
        return (
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--text-muted)] mb-4 break-words">
            {selected.device_name ? <span><strong>Name:</strong> {selected.device_name}</span> : null}
            {selected.owner_name || selected.owner_user_id ? (
              <span><strong>Owner:</strong> {selected.owner_name || selected.owner_user_id}</span>
            ) : null}
            {selected.location_label || selected.location ? (
              <span><strong>Location:</strong> {selected.location_label || selected.location}</span>
            ) : null}
            {selected.mac_address ? <span><strong>MAC:</strong> {selected.mac_address}</span> : null}
          </div>
        );
      })()}

      {error ? <p className="text-sm text-red-300 mb-4">{error}</p> : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        {cards.map((card: { label: string; value: string; note: string }) => (
          <div key={card.label} className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-4">
            <p className="text-xs text-[var(--text-muted)]">{card.label}</p>
            <p className="text-2xl font-bold mt-2 break-words">{card.value}</p>
            <p className="text-xs text-[var(--text-soft)] mt-1 break-words">{card.note}</p>
          </div>
        ))}
      </div>

      <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-4 md:p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-lg font-semibold">Moisture Trend</h2>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setRange("hour")} className={range === "hour" ? "px-3 py-1.5 rounded-lg bg-[var(--accent-strong)] text-white text-sm" : "rounded-lg bg-[var(--surface-soft)] text-[var(--text-muted)] text-sm"}>Hours</button>
            <button onClick={() => setRange("days")} className={range === "days" ? "px-3 py-1.5 rounded-lg bg-[var(--accent-strong)] text-white text-sm" : "rounded-lg bg-[var(--surface-soft)] text-[var(--text-muted)] text-sm"}>Days</button>
            <button onClick={() => setRange("month")} className={range === "month" ? "px-3 py-1.5 rounded-lg bg-[var(--accent-strong)] text-white text-sm" : "rounded-lg bg-[var(--surface-soft)] text-[var(--text-muted)] text-sm"}>Month</button>
          </div>
        </div>
        {loading ? <p className="text-sm text-[var(--text-muted)]">Loading readings...</p> : <LineChart wantedData={range} readings={readings} />}
      </div>

      <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-4 md:p-5">
        <h2 className="text-lg font-semibold mb-3">Recent Readings</h2>
        {readings.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-soft)] p-5 text-center">
            <p className="text-sm text-[var(--text-muted)]">No readings available.</p>
          </div>
        ) : null}
        <div className="space-y-3 text-sm">
          {readings.slice(0, 5).map((r: Reading) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2 last:border-0 last:pb-0">
              <span className="min-w-0 break-words">{new Date(r.created_at).toLocaleString()} - {r.mode}</span>
              <span className="shrink-0 text-[var(--accent)]">{Number(r.moisture).toFixed(1)}% / {Number(r.temperature).toFixed(1)}°C</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
