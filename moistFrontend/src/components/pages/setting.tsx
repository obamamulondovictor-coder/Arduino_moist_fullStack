import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { sileo } from "sileo";
import { getApiBaseUrl } from "../../services/api";
import { useTheme } from "../../hooks/useTheme";

interface Preferences {
  autoMode: boolean;
  emailAlert: boolean;
  smsAlert: boolean;
  threshold: string;
}

const PREFS_KEY = "agrisense-settings";
const DEFAULT_PREFS: Preferences = {
  autoMode: true,
  emailAlert: true,
  smsAlert: false,
  threshold: "30",
};

function readPrefs(): Preferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Preferences>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export default function SettingPage() {
  const [prefs, setPrefs] = useState<Preferences>(readPrefs);
  const { theme, isDark, setTheme } = useTheme();
  const apiBase: string = getApiBaseUrl();

  const updatePrefs = (patch: Partial<Preferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // Keep in-memory state when storage is unavailable.
    }
  };

  const handleSave = () => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore unavailable storage.
    }
    sileo.success({ title: "Preferences saved", description: "Settings have been updated." });
  };

  return (
    <div className="w-full min-w-0 text-[var(--text)]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold">Settings</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">Configure irrigation preferences and alert behavior.</p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-sm font-semibold text-white transition-colors"
        >
          Save preferences
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-5">
          <h2 className="text-lg font-semibold mb-4">Irrigation</h2>
          <div className="space-y-4 text-sm">
            <label className="flex items-center justify-between gap-4 min-w-0">
              <span>Automatic irrigation mode</span>
              <input
                type="checkbox"
                checked={prefs.autoMode}
                onChange={(e) => updatePrefs({ autoMode: e.target.checked })}
                className="accent-emerald-500 w-4 h-4 shrink-0"
              />
            </label>
            <label className="block min-w-0">
              <span className="block mb-2">Moisture threshold (%)</span>
              <input
                type="number"
                value={prefs.threshold}
                onChange={(e) => updatePrefs({ threshold: e.target.value })}
                className="w-full min-w-0 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] focus:outline-none focus:border-emerald-400"
              />
            </label>
            <p className="text-xs text-[var(--text-soft)]">Pump triggers when moisture falls below threshold in auto mode.</p>
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-5">
          <h2 className="text-lg font-semibold mb-4">Notifications</h2>
          <div className="space-y-4 text-sm">
            <label className="flex items-center justify-between gap-4 min-w-0">
              <span>Email alerts</span>
              <input
                type="checkbox"
                checked={prefs.emailAlert}
                onChange={(e) => updatePrefs({ emailAlert: e.target.checked })}
                className="accent-emerald-500 w-4 h-4 shrink-0"
              />
            </label>
            <label className="flex items-center justify-between gap-4 min-w-0">
              <span>SMS alerts</span>
              <input
                type="checkbox"
                checked={prefs.smsAlert}
                onChange={(e) => updatePrefs({ smsAlert: e.target.checked })}
                className="accent-emerald-500 w-4 h-4 shrink-0"
              />
            </label>
            <label className="block min-w-0">
              <span className="block mb-2">Alert email</span>
              <input type="email" value="admin@agrisense.local" readOnly className="w-full min-w-0 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] text-[var(--text-muted)]" />
            </label>
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-5 lg:col-span-2">
          <h2 className="text-lg font-semibold mb-3">Appearance</h2>
          <p className="text-sm text-[var(--text-muted)] mb-4">Choose how AgriSense looks on this device.</p>
          <div className="inline-flex flex-wrap gap-2 p-1 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)]">
            <button
              type="button"
              onClick={() => setTheme("light")}
              aria-pressed={theme === "light"}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                theme === "light"
                  ? "bg-emerald-700 text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:bg-white/10"
              }`}
            >
              <Sun className="text-base" /> Light
            </button>
            <button
              type="button"
              onClick={() => setTheme("dark")}
              aria-pressed={isDark}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                isDark
                  ? "bg-emerald-700 text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:bg-white/10"
              }`}
            >
              <Moon className="text-base" /> Dark
            </button>
          </div>
        </div>
      </div>

      <div className="mt-4 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-5">
        <h2 className="text-lg font-semibold mb-2">System Info</h2>
        <div className="text-sm text-[var(--text-muted)] space-y-1">
          <p className="break-all">Backend: {apiBase} (connected via API, auto-refresh on dashboard)</p>
          <p>Database: soilSystemDB</p>
          <p>Version: 0.1.0</p>
        </div>
      </div>
    </div>
  );
}
