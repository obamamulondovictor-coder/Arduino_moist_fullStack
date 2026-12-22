import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { Moon, Sun } from "lucide-react";
import { sileo } from "sileo";
import { MdDeviceUnknown, MdAutoDelete, MdWarning } from "react-icons/md";
import { FaArrowRight, FaRegEye } from "react-icons/fa";
import { CiWifiOn, CiWifiOff } from "react-icons/ci";
import { VscDebugRestart } from "react-icons/vsc";
import { IoSettingsOutline, IoSearch } from "react-icons/io5";
import LineChart from "../chartComp";
import { MetricCards } from "../MetricCards";
import { useDeviceSnapshot } from "../../hooks/useDeviceSnapshot";
import { useTheme } from "../../hooks/useTheme";
import type { LatestReading, Reading, SoilAlert } from "../../lib/defaults.ts";
import { fetchHealth, fetchLatestReadings, fetchAlerts, fetchReadings, setPumpState } from "../../services/api";

export default function MainDash() {
  const navigate = useNavigate();
  const [isOnline, setIsOnline] = useState<boolean>(false);
  const [wantedData, setWantedData] = useState<string>("days");
  const [searchValue, setSearchValue] = useState<string>("");
  const { devices, deviceId, selectDevice, snapshot, now, lastEvent, refreshSnapshot } = useDeviceSnapshot();
  const { isDark, toggleTheme } = useTheme();
  const [commandPending, setCommandPending] = useState<boolean>(false);
  const [commandMessage, setCommandMessage] = useState<string>("");
  const [latest, setLatest] = useState<LatestReading[]>([]);
  const [alerts, setAlerts] = useState<SoilAlert[]>([]);
  const [chartReadings, setChartReadings] = useState<Reading[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  const handleWantedData = (data: string) => {
    setWantedData(data);
  };

  const handlePumpCommand = async (state: "ON" | "OFF") => {
    if (!deviceId || commandPending) return;
    setCommandPending(true);
    setCommandMessage(`Sending ${state} command...`);
    try {
      await setPumpState(deviceId, state);
      refreshSnapshot();
    } catch (error) {
      setCommandMessage(error instanceof Error ? error.message : "Command failed");
    } finally {
      setCommandPending(false);
    }
  };

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (
        event.key === "/" &&
        !["INPUT", "TEXTAREA"].includes((event.target as HTMLElement)?.tagName) &&
        !(event.target as HTMLElement)?.isContentEditable
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") {
        searchRef.current?.blur();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => {
      window.removeEventListener("keydown", handleShortcut);
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const value: string = searchValue.trim();
      if (!value) return;
      const prev: string[] = JSON.parse(localStorage.getItem("searchValue") || "[]");
      if (!prev.some((item: string) => item.toLowerCase() === value.toLowerCase())) {
        localStorage.setItem("searchValue", JSON.stringify([value, ...prev].slice(0, 8)));
      }
    }, 1200);
    return () => {
      clearTimeout(timer);
    };
  }, [searchValue]);

  const streamMessage = (() => {
    if (!lastEvent) return "";
    if (lastEvent.type === "ack") {
      const ok = lastEvent.payload.ok === true;
      const message = String(lastEvent.payload.message || "");
      return ok ? "Pump command confirmed by device" : message || "Pump command failed";
    }
    if (lastEvent.type === "status") {
      return lastEvent.payload.online ? "Device online" : "Device offline";
    }
    return "";
  })();

  useEffect(() => {
    let cancelled: boolean = false;
    const loadData = async (): Promise<void> => {
      try {
        const [health, lats, alts, readings] = await Promise.all([
          fetchHealth(),
          fetchLatestReadings(),
          fetchAlerts(10),
          deviceId ? fetchReadings(deviceId, 200) : Promise.resolve([] as Reading[]),
        ]);
        if (cancelled) return;
        setIsOnline(health.ok);
        setLatest(lats);
        setAlerts(alts);
        setChartReadings(readings);
      } catch {
        if (!cancelled) setIsOnline(false);
      }
    };
    const start: number = window.setTimeout(() => { void loadData(); }, 0);
    const timer: number = window.setInterval(() => { void loadData(); }, 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, [deviceId]);

  const query = searchValue.trim().toLowerCase();
  const matchesQuery = (text: string | null | undefined): boolean =>
    !query || String(text || "").toLowerCase().includes(query);

  const latestByDevice: { [key: string]: LatestReading } = {};
  latest.forEach((r: LatestReading) => {
    latestByDevice[r.device_id] = r;
  });

  const searchedDevices = devices.filter(
    (d) =>
      matchesQuery(d.device_name) ||
      matchesQuery(d.device_id) ||
      matchesQuery(d.location) ||
      matchesQuery(d.location_label) ||
      matchesQuery(d.owner_name),
  );
  const featuredDevice = searchedDevices.length > 0 ? searchedDevices[0] : (query ? null : (devices[0] || null));
  const featuredReading: LatestReading | null = featuredDevice && latestByDevice[featuredDevice.device_id]
    ? latestByDevice[featuredDevice.device_id]
    : (latest.find((r) => matchesQuery(r.device_name) || matchesQuery(r.device_id)) || null);
  const featuredOnline: boolean = featuredDevice ? featuredDevice.status === "active" : false;
  const visibleAlerts = alerts.filter(
    (alert) => matchesQuery(alert.device_name) || matchesQuery(alert.device_id) || matchesQuery(alert.alert_message),
  );

  return (
    <div className="w-full min-w-0 min-h-screen p-3 md:p-5 text-gray-900 dark:text-white transition-colors duration-300">
      <div className="w-full min-w-0 mb-7">
        <nav className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="relative flex items-center w-full max-w-md min-w-0 group">
            <IoSearch
              className="
    absolute left-4
    text-gray-400 dark:text-emerald-500/70
    text-lg pointer-events-none
    group-focus-within:text-emerald-600
    dark:group-focus-within:text-emerald-400
    transition-colors
  "
            />
            <input
              type="search"
              name="device"
              ref={searchRef}
              id="deviceName"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Search devices, reports..."
              className="
      w-full min-w-0 pl-11 pr-16 py-3 rounded-xl
      bg-white dark:bg-green-950/60
      border border-gray-200 dark:border-white/10
      text-gray-800 dark:text-white
      placeholder-gray-400 text-sm
      focus:outline-none
      focus:border-emerald-500
      focus:ring-2 focus:ring-emerald-500/10
      transition-all shadow-sm
    "
            />
            <span
              className="
    absolute right-3
    flex items-center justify-center
    w-7 h-7 rounded-md
    text-xs font-semibold
    text-gray-500 dark:text-emerald-300/70
    bg-gray-100 dark:bg-green-900/70
    border border-gray-200 dark:border-white/10
    shadow-sm
    pointer-events-none
    group-focus-within:opacity-50
    transition-all
  "
            >
              /
            </span>
          </div>

          <div
            className="flex shrink-0 items-center gap-3 p-2 rounded-xl
              bg-white dark:bg-green-950/60
              border border-gray-200 dark:border-white/10 shadow-sm"
          >
            <button
              onClick={toggleTheme}
              className="p-2.5 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-white/10 transition-all cursor-pointer"
              title={isDark ? "Switch to light theme" : "Switch to dark theme"}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
            >
              {isDark ? <Sun className="text-lg" /> : <Moon className="text-lg" />}
            </button>

            <div className="h-6 w-px bg-gray-200 dark:bg-white/10"></div>

            <div className="flex items-center gap-2 text-xs font-semibold px-3">
              <span className="relative flex h-2.5 w-2.5">
                {isOnline && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                )}
                <span
                  className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                    isOnline ? "bg-emerald-500" : "bg-red-500"
                  }`}
                ></span>
              </span>
              <span
                className={
                  isOnline
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-500"
                }
              >
                {isOnline ? "Online" : "Offline"}
              </span>
            </div>
          </div>
        </nav>
      </div>

      <div className="mb-7">
        <div className="mb-5">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
            Dashboard Overview
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Monitor your smart agriculture system and devices in real time.
          </p>
        </div>

        <MetricCards
          snapshot={snapshot}
          now={now}
          onPumpCommand={(state) => { void handlePumpCommand(state); }}
          commandPending={commandPending}
        />
        {commandMessage || streamMessage ? (
          <p className="mt-2 text-xs text-[var(--text-muted)] break-words">
            {commandMessage || streamMessage}
          </p>
        ) : null}
      </div>

      <div className="bg-white dark:bg-green-950/40 border border-gray-200 dark:border-white/10 rounded-2xl p-4 sm:p-5 shadow-sm mb-7 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight">Device Management</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              Manage and monitor your connected agricultural devices.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/device")}
            className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:gap-3 transition-all"
          >
            View All <FaArrowRight />
          </button>
        </div>

        <div className="border border-gray-200 dark:border-white/10 rounded-2xl p-4 md:p-5 bg-gray-50 dark:bg-[#031b10] min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 shrink-0 rounded-xl bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center text-2xl">
                <MdDeviceUnknown />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-base break-words">{featuredDevice ? featuredDevice.device_name : "No device"}</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 break-all">
                  {featuredDevice ? featuredDevice.device_id : "Waiting for device telemetry"}
                </p>
                {featuredDevice?.owner_name || featuredDevice?.owner_user_id ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1 break-words">
                    Owner: {featuredDevice.owner_name || featuredDevice.owner_user_id}
                  </p>
                ) : null}
              </div>
            </div>

            <div
              className={`flex shrink-0 items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold ${
                featuredOnline
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400"
                  : "bg-red-100 text-red-700 dark:bg-red-500/10 dark:text-red-400"
              }`}
            >
              {featuredOnline ? <CiWifiOn className="text-lg" /> : <CiWifiOff className="text-lg" />}
              {featuredOnline ? "Active" : "Inactive"}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 border-y border-gray-200 dark:border-white/10">
            <div className="min-w-0">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Device Location</p>
              <p className="text-sm font-semibold break-words">
                {featuredDevice?.location_label || featuredDevice?.location || "--"}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Owner</p>
              <p className="text-sm font-semibold break-words">
                {featuredDevice?.owner_name || featuredDevice?.owner_user_id || "--"}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Last Seen</p>
              <p className="text-sm font-semibold break-words">
                {featuredReading ? new Date(featuredReading.created_at).toLocaleString() : (featuredDevice ? new Date(featuredDevice.registered_at).toLocaleString() : "--")}
              </p>
            </div>
          </div>

          {devices.length > 1 ? (
            <div className="flex flex-wrap gap-2 pt-4">
              {devices.map((device) => (
                <button
                  key={device.device_id}
                  type="button"
                  onClick={() => selectDevice(device.device_id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    device.device_id === (deviceId || devices[0]?.device_id)
                      ? "border-emerald-600 bg-emerald-700 text-white"
                      : "border-gray-200 dark:border-white/10 bg-white dark:bg-green-950/60 text-gray-700 dark:text-gray-200 hover:border-emerald-500"
                  }`}
                >
                  {device.device_name}
                </button>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2 sm:gap-3 mt-5">
            <button
              type="button"
              onClick={() => navigate("/device")}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-all"
            >
              <FaRegEye />
              View Details
            </button>
            <button
              type="button"
              onClick={() => {
                refreshSnapshot();
                sileo.info({ title: "Device refreshed", description: "Latest state requested from the backend." });
              }}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 dark:border-white/10 hover:bg-emerald-50 dark:hover:bg-white/10 text-sm font-semibold transition-all"
            >
              <VscDebugRestart />
              Restart
            </button>
            <button
              type="button"
              onClick={() => navigate("/setting")}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 dark:border-white/10 hover:bg-emerald-50 dark:hover:bg-white/10 text-sm font-semibold transition-all"
            >
              <IoSettingsOutline />
              Configure
            </button>
            <button
              type="button"
              onClick={() => sileo.info({ title: "Device removal", description: "Removing a registered device requires backend support." })}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 text-sm font-semibold transition-all"
            >
              <MdAutoDelete />
              Remove
            </button>
          </div>
        </div>

        <div className="mt-7 bg-gray-50 dark:bg-[#031b10] p-4 md:p-5 rounded-2xl border border-gray-200 dark:border-white/10 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div className="min-w-0">
              <h3 className="font-bold text-lg tracking-wide">Sensor Trend</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Monitor historical sensor measurements (real-time from backend).
              </p>
            </div>

            <div className="flex flex-row gap-1 w-fit max-w-full p-1 bg-gray-200/70 dark:bg-green-950/80 rounded-xl">
              <button
                className={`px-3 sm:px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  wantedData === "hour"
                    ? "bg-emerald-700 text-white shadow-sm"
                    : "hover:bg-white dark:hover:bg-white/10 text-gray-600 dark:text-gray-300"
                }`}
                onClick={() => handleWantedData("hour")}
              >
                Hours
              </button>
              <button
                className={`px-3 sm:px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  wantedData === "days"
                    ? "bg-emerald-700 text-white shadow-sm"
                    : "hover:bg-white dark:hover:bg-white/10 text-gray-600 dark:text-gray-300"
                }`}
                onClick={() => handleWantedData("days")}
              >
                Days
              </button>
              <button
                className={`px-3 sm:px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  wantedData === "month"
                    ? "bg-emerald-700 text-white shadow-sm"
                    : "hover:bg-white dark:hover:bg-white/10 text-gray-600 dark:text-gray-300"
                }`}
                onClick={() => handleWantedData("month")}
              >
                Month
              </button>
            </div>
          </div>

          <div className="w-full min-w-0 overflow-hidden">
            <LineChart wantedData={wantedData} readings={chartReadings} />
          </div>
        </div>

        <div className="bg-gray-50 dark:bg-[#031b10] p-4 md:p-5 mt-7 rounded-2xl border border-gray-200 dark:border-white/10 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-2xl shrink-0 bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 p-3 rounded-xl">
                <MdWarning />
              </span>
              <div className="min-w-0">
                <h3 className="font-bold text-lg">System Alerts</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Important device and system notifications.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate("/notification")}
              className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-2 hover:gap-3 transition-all"
            >
              View All <FaArrowRight />
            </button>
          </div>

          <div className="bg-white dark:bg-green-950/60 border border-gray-200 dark:border-white/10 rounded-xl p-4">
            {visibleAlerts.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">No alerts from backend.</p>
            ) : null}
            {visibleAlerts.slice(0, 5).map((alert: SoilAlert, index: number) => (
              <div
                key={alert.id}
                className={
                  "flex flex-wrap items-center justify-between gap-3 py-3 " +
                  (index < Math.min(visibleAlerts.length, 5) - 1 ? "border-b border-gray-100 dark:border-white/10" : "")
                }
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span className={"w-2.5 h-2.5 mt-1.5 shrink-0 rounded-full " + (Number(alert.moisture_level) < 20 ? "bg-red-500" : "bg-orange-500")}></span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold break-words">Low Moisture - {alert.device_name || alert.device_id}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 break-words">
                      {alert.alert_message} ({Number(alert.moisture_level).toFixed(1)}%)
                    </p>
                  </div>
                </div>
                <span className="text-xs text-gray-400 shrink-0">{new Date(alert.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
