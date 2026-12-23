import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ListChecks,
  Loader2,
  RefreshCw,
  Save,
  Upload,
  Usb,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { sileo } from "sileo";
import { useAccount } from "../hooks/accountContext";
import {
  fetchDeviceByMac,
  fetchFirmwareLatest,
  fetchSessionUser,
  registerOwnedDevice,
  updateDeviceConfig,
} from "../services/api.ts";
import {
  findCompatibleEsp32,
  flashEsp32,
  inspectPort,
  isWebSerialSupported,
  listAuthorizedPorts,
  readInfoOverSerial,
  requestSerialPort,
  sendConfigOverSerial,
  type Esp32Inspection,
  type ScanResult,
} from "../lib/esp32Setup.ts";
import {
  isFirmwareCached,
  loadFirmwareBinary,
  readCachedManifest,
  saveCachedManifest,
} from "../lib/firmwareCache.ts";
import {
  enqueuePendingRegistration,
  readPendingRegistrations,
  removePendingRegistration,
} from "../lib/pendingDeviceQueue.ts";
import type { FirmwareRelease } from "../lib/defaults.ts";

type SetupStatus =
  | "idle"
  | "checking"
  | "compatible"
  | "no-match"
  | "flashing"
  | "success"
  | "error";

interface DeviceInfo {
  chip: string;
  mac: string;
  flashMB: number;
  owner: string;
  ownerId: string | null;
  isRegistered: boolean;
}

interface ChecklistItem {
  id: string;
  label: string;
  status: "pass" | "fail" | "warn" | "checking";
  detail: string;
}

export default function DeviceSetupHelp() {
  const { account } = useAccount();
  const [status, setStatus] = useState<SetupStatus>("idle");
  const [logs, setLogs] = useState<string[]>([]);
  const [progress, setProgress] = useState<number>(0);
  const [release, setRelease] = useState<FirmwareRelease | null>(null);
  const [cachedReady, setCachedReady] = useState<boolean>(false);
  const [updateAvailable, setUpdateAvailable] = useState<boolean>(false);
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | null>(null);
  const [form, setForm] = useState<{ name: string; locationLabel: string }>({
    name: "",
    locationLabel: "",
  });
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [selectedPortLabel, setSelectedPortLabel] = useState<string | null>(null);
  const [runtimeChecking, setRuntimeChecking] = useState<boolean>(false);
  const inspectionRef = useRef<Esp32Inspection | null>(null);
  const runtimeCheckRef = useRef<Promise<void> | null>(null);
  const releaseRef = useRef<FirmwareRelease | null>(null);
  const accountRef = useRef(account);
  const autoScanRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    accountRef.current = account;
  }, [account]);

  useEffect(() => {
    releaseRef.current = release;
  }, [release]);

  const addLog = useCallback((message: string) => {
    const line = `[${new Date().toLocaleTimeString()}] ${message}`;
    setLogs((previous) => [...previous.slice(-60), line]);
  }, []);

  const setCheck = (item: ChecklistItem) => {
    setChecklist((previous) => [...previous.filter((entry) => entry.id !== item.id), item]);
  };

  const verifyDeviceRuntime = (inspection: Esp32Inspection): Promise<void> => {
    const task = (async () => {
      setRuntimeChecking(true);
      setCheck({
      id: "runtime",
      label: "ESP32 Wi-Fi, NVS & Serial config",
      status: "checking",
      detail: "Waiting for boot, then reading GET_INFO at 115200 baud...",
    });
    try {
      await inspection.transport.disconnect().catch(() => {});
      await new Promise((resolve) => window.setTimeout(resolve, 1800));
      const info = await readInfoOverSerial(inspection.port, addLog);
      if (!info) {
        setCheck({
          id: "runtime",
          label: "ESP32 Wi-Fi, NVS & Serial config",
          status: "warn",
          detail: "No GET_INFO reply; upload compatible firmware to enable NVS config.",
        });
        return;
      }
      const wifiOk = info.wifi === "OK";
      const nvsOk = info.nvs === "OK";
      setCheck({
        id: "runtime",
        label: "ESP32 Wi-Fi, NVS & Serial config",
        status: wifiOk && nvsOk ? "pass" : "warn",
        detail: `Wi-Fi ${String(info.wifi_ssid || "unknown")}: ${wifiOk ? "connected" : "not connected"}; NVS: ${nvsOk ? "ready" : "unavailable"}; firmware ${String(info.firmware || "unknown")}`,
      });
      if (typeof info.name === "string" && info.name) {
        setForm((previous) => ({ ...previous, name: info.name as string }));
      }
      if (typeof info.loc === "string" && info.loc) {
        setForm((previous) => ({ ...previous, locationLabel: info.loc as string }));
      }
    } catch (error) {
      setCheck({
        id: "runtime",
        label: "ESP32 Wi-Fi, NVS & Serial config",
        status: "warn",
        detail: "GET_INFO unavailable: " + (error instanceof Error ? error.message : String(error)),
      });
    } finally {
      runtimeCheckRef.current = null;
      setRuntimeChecking(false);
    }
    })();
    runtimeCheckRef.current = task;
    return task;
  };

  useEffect(() => {
    return () => {
      void inspectionRef.current?.transport.disconnect().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const flushPending = async () => {
      const currentAccount = accountRef.current;
      if (!currentAccount) return;
      const pending = readPendingRegistrations();
      for (const item of pending) {
        try {
          await registerOwnedDevice(item);
          removePendingRegistration(item.macAddress);
          addLog(`Offline registration synced for ${item.macAddress}.`);
          window.dispatchEvent(new Event("agrisense-device-change"));
        } catch {
          break;
        }
      }
    };
    const timer = window.setTimeout(() => {
      void flushPending();
    }, 0);
    window.addEventListener("online", flushPending);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", flushPending);
    };
  }, [addLog]);

  useEffect(() => {
    const serial = navigator.serial;
    if (!serial) return;
    const onConnect = () => {
      void autoScanRef.current();
    };
    serial.addEventListener("connect", onConnect);
    return () => serial.removeEventListener("connect", onConnect);
  }, []);

  const loadManifest = useCallback(async (): Promise<FirmwareRelease | null> => {
    try {
      const manifest = await fetchFirmwareLatest();
      setRelease(manifest);
      saveCachedManifest(manifest);
      const ready = await isFirmwareCached(manifest);
      setCachedReady(ready);
      setCheck({
        id: "manifest",
        label: "Firmware manifest & offline cache",
        status: "pass",
        detail: `v${manifest.version} · ${manifest.supportedChip} · ${manifest.minFlashMB}MB min · ${ready ? "cached" : "online"}`,
      });
      addLog(`Firmware manifest v${manifest.version} loaded.`);
      return manifest;
    } catch {
      const manifest = readCachedManifest();
      setRelease(manifest);
      const ready = manifest ? await isFirmwareCached(manifest) : false;
      setCachedReady(ready);
      setCheck({
        id: "manifest",
        label: "Firmware manifest & offline cache",
        status: manifest && ready ? "warn" : "fail",
        detail: manifest
          ? `Offline cache v${manifest.version} (${ready ? "ready" : "incomplete"})`
          : "Backend offline and no cached firmware; connect online once.",
      });
      addLog("Backend offline; using cached firmware manifest if available.");
      return manifest;
    }
  }, [addLog]);

  useEffect(() => {
    let active = true;
    const check = async () => {
      if (!active || document.hidden) return;
      const previous = readCachedManifest();
      const manifest = await loadManifest();
      if (
        manifest &&
        previous &&
        (previous.version !== manifest.version || previous.sha256 !== manifest.sha256)
      ) {
        setUpdateAvailable(true);
        addLog(`Update available: v${previous.version} -> v${manifest.version}`);
      }
    };
    void check();
    const interval = window.setInterval(() => void check(), 60000);
    const onVisibility = () => {
      if (!document.hidden) void check();
    };
    const onFocus = () => void check();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [addLog, loadManifest]);

  const applyInspection = async (
    inspection: Esp32Inspection,
    result: ScanResult,
  ) => {
    inspectionRef.current = inspection;
    setSelectedPortLabel(inspection.portLabel);
    setScan(result);
    addLog(
      `Selected ${inspection.portLabel}: ${inspection.chip} | MAC: ${inspection.mac} | Flash: ${inspection.flashMB}MB`,
    );

    const existing = await fetchDeviceByMac(inspection.mac).catch(() => null);
    setDeviceInfo({
      chip: inspection.chip,
      mac: inspection.mac,
      flashMB: inspection.flashMB,
      owner:
        existing?.owner_name ||
        existing?.owner?.name ||
        account?.fullName ||
        "You",
      ownerId: existing?.owner_user_id || existing?.owner?.id || null,
      isRegistered: Boolean(existing),
    });
    setForm({
      name:
        existing?.device_name ||
        `Irrigation-ESP-${inspection.mac.slice(-5).replace(":", "")}`,
      locationLabel: existing?.location_label || existing?.location || "",
    });

    for (const check of inspection.checks) {
      setCheck({
        id: check.id,
        label: check.label,
        status: check.ok ? "pass" : "fail",
        detail: check.detail,
      });
    }

    const manifest = releaseRef.current;
    if (manifest) {
      const chipOk = String(manifest.supportedChip || "ESP32").toUpperCase() === inspection.chip.toUpperCase();
      const flashOk = inspection.flashMB >= (Number(manifest.minFlashMB) || 4);
      setCheck({
        id: "compat",
        label: "Firmware compatibility",
        status: chipOk && flashOk ? "pass" : "fail",
        detail: chipOk && flashOk
          ? `${inspection.chip} ${inspection.flashMB}MB meets ${manifest.supportedChip} / ${manifest.minFlashMB}MB+`
          : `Needs ${manifest.supportedChip} with >= ${manifest.minFlashMB}MB flash (found ${inspection.chip} ${inspection.flashMB}MB)`,
      });
      if (!chipOk || !flashOk) {
        setStatus("no-match");
        setErrorMsg(`Connected board does not meet firmware requirements (${manifest.supportedChip}, >= ${manifest.minFlashMB}MB flash).`);
        sileo.error({ title: "Incompatible board", description: `Found ${inspection.chip} ${inspection.flashMB}MB; requires ${manifest.supportedChip} >= ${manifest.minFlashMB}MB.`, duration: 7000 });
        return;
      }
    }
    setCheck({
      id: "port",
      label: "USB port matched",
      status: "pass",
      detail: `${inspection.portLabel} · ${inspection.chip}`,
    });

    setStatus("compatible");
    setErrorMsg("");
    sileo.success({
      title: "Compatible ESP32 selected",
      description: `${inspection.chip} (${inspection.mac})`,
    });
    void verifyDeviceRuntime(inspection);
  };

  const handleSelectCandidate = async (
    candidate: Esp32Inspection,
    result: ScanResult,
  ) => {
    if (inspectionRef.current && inspectionRef.current !== candidate) {
      await inspectionRef.current.transport.disconnect().catch(() => {});
    }
    await applyInspection(candidate, result);
  };

  const autoScan = async () => {
    if (!isWebSerialSupported()) {
      setStatus("error");
      setErrorMsg(
        "Web Serial API is not supported in this browser. Use Chrome, Edge, Opera, or Brave on desktop over HTTPS or localhost.",
      );
      return;
    }

    setStatus("checking");
    setErrorMsg("");
    setProgress(0);
    setScan(null);
    setLogs([]);
    setChecklist([
      {
        id: "browser",
        label: "Browser Web Serial support",
        status: "pass",
        detail: "Chromium desktop browser with Web Serial API",
      },
      {
        id: "manifest",
        label: "Firmware manifest & offline cache",
        status: "checking",
        detail: "Fetching active release...",
      },
      {
        id: "ports",
        label: "USB device loop",
        status: "checking",
        detail: "Enumerating connected USB ports...",
      },
    ]);
    addLog("Scanning connected USB devices for a compatible ESP32...");

    try {
      const manifest = await loadManifest();
      const ports = await listAuthorizedPorts();
      if (!ports.length) {
        setCheck({
          id: "ports",
          label: "USB device loop",
          status: "fail",
          detail: "0 authorized USB ports found",
        });
        setStatus("no-match");
        setErrorMsg(
          "No USB devices have been granted access yet. Click 'Grant USB Access' and select your ESP32 once; future scans will auto-detect it.",
        );
        addLog("No authorized USB ports found.");
        return;
      }

      const result = await findCompatibleEsp32(
        ports,
        manifest?.minFlashMB ?? 4,
        manifest?.supportedChip ?? "ESP32",
        addLog,
      );
      setCheck({
        id: "ports",
        label: "USB device loop",
        status: result.compatible ? "pass" : "fail",
        detail: `Checked ${result.scanned} USB port(s), ${result.results.filter((entry) => entry.inspection?.compatible).length} compatible match(es)`,
      });
      setScan(result);
      if (result.compatible) {
        await applyInspection(result.compatible, result);
        return;
      }

      for (const entry of result.results) {
        const detail =
          entry.error ||
          entry.inspection?.checks.find((check) => !check.ok)?.detail ||
          "Unknown";
        setCheck({
          id: "port-" + entry.portLabel,
          label: "Port " + entry.portLabel,
          status: "fail",
          detail,
        });
      }
      const reasons = result.results
        .map((entry) => {
          const detail =
            entry.error ||
            entry.inspection?.checks.find((check) => !check.ok)?.detail ||
            "Unknown";
          return `${entry.portLabel}: ${detail}`;
        })
        .join(" | ");
      setStatus("no-match");
      setErrorMsg(
        `Checked ${result.scanned} connected USB device(s); none matched the ESP32-WROOM requirements. ${reasons} Plug in your ESP32 or click 'Grant USB Access' to choose it.`,
      );
    } catch (error) {
      setStatus("error");
      setErrorMsg(
        error instanceof Error ? error.message : "Failed to scan USB devices.",
      );
      addLog("Error: " + (error instanceof Error ? error.message : String(error)));
    }
  };

  useEffect(() => {
    autoScanRef.current = autoScan;
  });

  const handleGrantPort = async () => {
    setStatus("checking");
    setErrorMsg("");
    setChecklist([
      {
        id: "browser",
        label: "Browser Web Serial support",
        status: "pass",
        detail: "Chromium desktop browser with Web Serial API",
      },
      {
        id: "ports",
        label: "Selected USB port",
        status: "checking",
        detail: "Waiting for device selection...",
      },
    ]);
    try {
      const manifest = releaseRef.current || (await loadManifest());
      addLog("Waiting for USB device selection...");
      const port = await requestSerialPort();
      addLog("New USB port authorized; checking compatibility...");
      const inspection = await inspectPort(
        port,
        manifest?.minFlashMB ?? 4,
        manifest?.supportedChip ?? "ESP32",
        addLog,
      );
      if (!inspection.compatible) {
        await inspection.transport.disconnect().catch(() => {});
        const failed = inspection.checks.find((check) => !check.ok);
        setStatus("no-match");
        setCheck({
          id: "ports",
          label: "Selected USB port",
          status: "fail",
          detail: `${inspection.portLabel}: ${failed?.detail || "Unsupported board"}`,
        });
        for (const check of inspection.checks) {
          setCheck({
            id: check.id,
            label: check.label,
            status: check.ok ? "pass" : "fail",
            detail: check.detail,
          });
        }
        setErrorMsg(
          `Selected ${inspection.portLabel} failed the ${failed?.label || "compatibility"} check: ${failed?.detail || "Unsupported board"}.`,
        );
        return;
      }
      await applyInspection(inspection, {
        compatible: inspection,
        scanned: (await listAuthorizedPorts()).length,
        results: [{ portLabel: inspection.portLabel, inspection, error: null }],
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);
      setStatus("no-match");
      setErrorMsg(message.includes("No port selected") ? "USB port selection cancelled." : message);
      addLog("Error: " + message);
    }
  };

  const handleFlash = async () => {
    const inspection = inspectionRef.current;
    const currentAccount = accountRef.current;
    if (!inspection || !deviceInfo || !currentAccount) return;

    setStatus("flashing");
    setErrorMsg("");
    setProgress(0);

    try {
      await runtimeCheckRef.current?.catch(() => {});
      const manifest = releaseRef.current || readCachedManifest();
      if (!manifest) {
        throw new Error(
          "No firmware manifest available. Connect while online once to cache the firmware.",
        );
      }
      const binary = await loadFirmwareBinary(manifest, addLog);
      setCachedReady(true);
      addLog(
        `Flashing ${binary.data.length} bytes at 0x10000 (SHA-256 ${binary.sha256.slice(0, 12)}...)`,
      );

      await flashEsp32(inspection.transport, binary.data, setProgress, addLog);
      addLog("Flash complete; restarting ESP32...");
      await inspection.transport.disconnect().catch(() => {});

      await new Promise((resolve) => window.setTimeout(resolve, 1800));
      const session = await fetchSessionUser().catch(() => null);
      try {
        const saved = await sendConfigOverSerial(
          inspection.port,
          {
            name: form.name.trim() || deviceInfo.mac,
            location: form.locationLabel.trim(),
            ownerId: session?.id || "",
            ownerName: currentAccount.fullName,
          },
          addLog,
        );
        addLog(
          saved
            ? "NVS config written over Serial (no re-flash needed next time)."
            : "ESP32 did not acknowledge NVS config; upload still succeeded.",
        );
      } catch {
        addLog("Serial config skipped after restart.");
      }

      const registration = {
        macAddress: inspection.mac,
        deviceName: form.name.trim() || `ESP32-${inspection.mac.slice(-5)}`,
        locationLabel: form.locationLabel.trim(),
        firmwareVersion: manifest.version,
        chipModel: inspection.chip,
      };
      try {
        await registerOwnedDevice(registration);
        removePendingRegistration(inspection.mac);
        addLog("Device ownership registered in backend database.");
      } catch {
        enqueuePendingRegistration(registration);
        addLog("Offline: device registration queued until back online.");
      }

      setCheck({
        id: "flash",
        label: "Firmware upload",
        status: "pass",
        detail: `v${manifest.version} flashed & restarted (SHA-256 verified)`,
      });
      setProgress(100);
      setStatus("success");
      void verifyDeviceRuntime(inspection);
      window.dispatchEvent(new Event("agrisense-device-change"));
      sileo.success({
        title: "Firmware uploaded",
        description: `${registration.deviceName} is ready.`,
      });
    } catch (error) {
      setStatus("error");
      setErrorMsg(
        "Upload failed: " +
          (error instanceof Error ? error.message : String(error)),
      );
      addLog(
        "Error: " + (error instanceof Error ? error.message : String(error)),
      );
    }
  };

  const handleSaveConfigOnly = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const inspection = inspectionRef.current;
    const currentAccount = accountRef.current;
    if (!deviceInfo || !currentAccount) return;
    const deviceName = form.name.trim();
    if (!deviceName) {
      setErrorMsg("Device name is required.");
      return;
    }
    setErrorMsg("");
    addLog(`Updating config for ${deviceInfo.mac} without re-flashing...`);

    let dbSaved = false;
    try {
      await updateDeviceConfig(deviceInfo.mac, {
        deviceName,
        locationLabel: form.locationLabel.trim(),
      });
      dbSaved = true;
      addLog("Name & location saved to backend database.");
    } catch (error) {
      addLog(
        "Backend config save failed: " +
          (error instanceof Error ? error.message : String(error)),
      );
    }

    let serialSaved = false;
    if (inspection) {
      try {
        await runtimeCheckRef.current?.catch(() => {});
        await inspection.transport.disconnect().catch(() => {});
        const session = await fetchSessionUser().catch(() => null);
        serialSaved = await sendConfigOverSerial(
          inspection.port,
          {
            name: deviceName,
            location: form.locationLabel.trim(),
            ownerId: session?.id || deviceInfo.ownerId || "",
            ownerName: currentAccount.fullName,
          },
          addLog,
        );
        if (serialSaved) {
          addLog("Sent SET_CONFIG to ESP32 NVS over Serial at 115200 baud.");
        }
      } catch (error) {
        addLog(
          "Serial config unavailable: " +
            (error instanceof Error ? error.message : String(error)),
        );
      }
    }

    if (dbSaved || serialSaved) {
      window.dispatchEvent(new Event("agrisense-device-change"));
      sileo.success({
        title: "Device config saved",
        description: serialSaved
          ? "Updated in ESP32 NVS and database without re-flashing."
          : "Updated in database; connect USB to sync ESP32 NVS.",
      });
    } else {
      setErrorMsg("Could not save config to the device or backend.");
    }
  };

  const supported = isWebSerialSupported();
  const busy = status === "checking" || status === "flashing";

  return (
    <div className="w-full min-w-0 mb-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Usb className="text-lg text-[var(--accent)]" />
            <h2 className="text-lg font-semibold">ESP32-WROOM USB Setup</h2>
          </div>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Check compatibility, flash irrigation firmware, and rename your device without re-uploading.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {updateAvailable ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger-border)] px-3 py-1 text-xs font-semibold">
              <RefreshCw className="text-sm" /> Update available{release ? ` v${release.version}` : ""}
            </span>
          ) : null}
          {cachedReady ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-emerald-400/30 px-3 py-1 text-xs font-semibold">
              <CheckCircle2 className="text-sm" /> Offline-ready firmware cached
            </span>
          ) : null}
          {!supported ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger-border)] px-3 py-1 text-xs font-semibold">
              <WifiOff className="text-sm" /> Web Serial unavailable
            </span>
          ) : null}
        </div>
      </div>

      <div className="aspect-video w-full max-w-2xl rounded-xl overflow-hidden bg-black/40 border border-[var(--border)] flex items-center justify-center">
        <video controls preload="none" className="w-full h-full" poster="/assets/esp32-setup-poster.jpg">
          <source src="/videos/esp32-setup-guide.mp4" type="video/mp4" />
          Setup video guide slot: add /videos/esp32-setup-guide.mp4
        </video>
      </div>

      <div className="flex flex-wrap gap-3 items-center">
        <button
          type="button"
          onClick={autoScan}
          disabled={busy}
          className="flex items-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-sm font-semibold text-white transition-colors disabled:opacity-50"
        >
          {status === "checking" ? (
            <Loader2 className="text-base animate-spin" />
          ) : (
            <Usb className="text-base" />
          )}
          {status === "checking" ? "Checking all USB devices..." : "Scan USB for ESP32"}
        </button>

        <button
          type="button"
          onClick={handleGrantPort}
          disabled={busy}
          className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm font-semibold text-[var(--text)] hover:border-emerald-500 transition-colors disabled:opacity-50"
        >
          Grant USB Access
        </button>

        {status === "compatible" || status === "success" ? (
          <button
            type="button"
            onClick={handleFlash}
            disabled={busy || runtimeChecking}
            className="flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors disabled:opacity-50"
          >
            {busy || runtimeChecking ? (
              <Loader2 className="text-base animate-spin" />
            ) : (
              <Upload className="text-base" />
            )}
            {runtimeChecking
              ? "Checking Wi-Fi & NVS..."
              : busy
                ? "Uploading..."
                : `Upload Firmware${release ? ` v${release.version}` : ""}`}
          </button>
        ) : null}

        {status === "error" && selectedPortLabel ? (
          <button
            type="button"
            onClick={handleFlash}
            className="flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-700 px-4 py-2 text-sm font-semibold text-white transition-colors"
          >
            <RefreshCw className="text-base" /> Retry Upload
          </button>
        ) : null}
      </div>

      {status === "checking" ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-[var(--accent-soft)] text-[var(--accent)] px-3 py-2 text-sm font-semibold">
          <Loader2 className="text-base animate-spin" />
          Looping through connected USB ports and checking code compatibility...
        </div>
      ) : null}

      {status === "compatible" ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-[var(--accent-soft)] text-[var(--accent)] px-3 py-2 text-sm font-semibold">
          <CheckCircle2 className="text-base" />
          Compatible ESP32 selected — ready to upload firmware.
        </div>
      ) : null}

      {errorMsg ? (
        <div className="flex items-start gap-2 rounded-lg bg-[var(--danger-soft)] border border-[var(--danger-border)] text-[var(--danger)] p-3 text-sm break-words">
          <XCircle className="text-base shrink-0 mt-0.5" />
          <span>
            {status === "no-match" ? <strong>Not compatible: </strong> : null}
            {errorMsg}
          </span>
        </div>
      ) : null}

      {checklist.length > 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ListChecks className="text-base text-[var(--accent)]" />
            Compatibility Checklist
            {status === "checking" ? <Loader2 className="text-sm animate-spin text-[var(--accent)]" /> : null}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {checklist.map((item) => (
              <div
                key={item.id}
                className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3"
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  {item.status === "pass" ? (
                    <CheckCircle2 className="text-base shrink-0 text-[var(--accent)]" />
                  ) : item.status === "fail" ? (
                    <XCircle className="text-base shrink-0 text-[var(--danger)]" />
                  ) : item.status === "warn" ? (
                    <AlertTriangle className="text-base shrink-0 text-amber-500" />
                  ) : (
                    <Loader2 className="text-base shrink-0 animate-spin text-blue-500" />
                  )}
                  <span className="break-words">{item.label}</span>
                </div>
                <p className="text-xs text-[var(--text-muted)] mt-1 break-words">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {scan && scan.results.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Wifi className="text-base text-[var(--accent)]" />
            Detected USB Devices ({scan.results.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {scan.results.map((entry) => (
              <div
                key={entry.portLabel}
                className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 text-xs space-y-0.5 break-words">
                  <div className="font-semibold text-sm flex items-center gap-1.5">
                    {entry.inspection?.compatible ? (
                      <CheckCircle2 className="text-base text-[var(--accent)]" />
                    ) : (
                      <XCircle className="text-base text-[var(--danger)]" />
                    )}
                    {entry.portLabel}
                  </div>
                  {entry.inspection ? (
                    <div className="text-[var(--text-muted)]">
                      {entry.inspection.chip} · {entry.inspection.mac} · {entry.inspection.flashMB}MB
                    </div>
                  ) : null}
                  <div className="text-[var(--text-muted)] break-words">
                    {entry.error ||
                      entry.inspection?.checks.find((check) => !check.ok)?.detail ||
                      "All checks passed"}
                  </div>
                </div>
                {entry.inspection?.compatible && entry.portLabel !== selectedPortLabel ? (
                  <button
                    type="button"
                    onClick={() => void handleSelectCandidate(entry.inspection!, scan)}
                    className="shrink-0 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                  >
                    Select this ESP32
                  </button>
                ) : null}
                {entry.portLabel === selectedPortLabel ? (
                  <span className="shrink-0 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] px-2.5 py-1 text-xs font-semibold">
                    Selected
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {deviceInfo ? (
        <form onSubmit={handleSaveConfigOnly} className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="break-all">
              <strong>Chip:</strong> {deviceInfo.chip} ({deviceInfo.flashMB}MB)
            </span>
            <span className="break-all">
              <strong>MAC:</strong> {deviceInfo.mac}
            </span>
            <span className="break-words">
              <strong>Owner:</strong> {deviceInfo.owner}
              {deviceInfo.isRegistered ? " (registered)" : " (new)"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block min-w-0">
              <span className="block text-xs text-[var(--text-soft)] mb-1">Device Name</span>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Greenhouse A"
                className="w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
              />
            </label>
            <label className="block min-w-0">
              <span className="block text-xs text-[var(--text-soft)] mb-1">Placement Location</span>
              <input
                type="text"
                value={form.locationLabel}
                onChange={(e) => setForm((prev) => ({ ...prev, locationLabel: e.target.value }))}
                placeholder="North Field"
                className="w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--text)] hover:border-emerald-500 transition-colors disabled:opacity-50"
          >
            <Save className="text-sm" /> Save Name & Location Only (No Re-Flash)
          </button>
        </form>
      ) : null}

      {status === "flashing" || status === "success" ? (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-[var(--text-muted)]">
            <span>{status === "success" ? "Upload complete & restarted" : "Uploading firmware..."}</span>
            <span>{progress}%</span>
          </div>
          <div className="w-full h-3 bg-[var(--surface-soft)] rounded-full overflow-hidden border border-[var(--border)]">
            <div
              className="h-full bg-emerald-600 transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      ) : null}

      {logs.length > 0 ? (
        <div className="rounded-lg bg-black/70 border border-[var(--border)] p-3 font-mono text-xs text-emerald-300 max-h-40 overflow-y-auto space-y-1">
          {logs.map((line, index) => (
            <div key={index} className="break-all">{line}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
