import { ESPLoader, Transport } from "esptool-js";
import type { FlashSizeValues, IEspLoaderTerminal } from "esptool-js";

export interface CheckResult {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
  status?: "pass" | "fail" | "warn" | "checking";
}

export interface Esp32Inspection {
  port: SerialPort;
  transport: Transport;
  loader: ESPLoader;
  chip: string;
  mac: string;
  flashMB: number;
  checks: CheckResult[];
  compatible: boolean;
  portLabel: string;
}

export interface PortProbeResult {
  portLabel: string;
  inspection: Esp32Inspection | null;
  error: string | null;
}

export interface ScanResult {
  compatible: Esp32Inspection | null;
  scanned: number;
  results: PortProbeResult[];
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== "undefined" && "serial" in navigator;
}

export function createLoaderTerminal(onLog: (message: string) => void): IEspLoaderTerminal {
  return {
    clean: () => {},
    writeLine: (data: string) => onLog(data.trimEnd()),
    write: (data: string) => onLog(data.trimEnd()),
  };
}

export function normalizeMacAddress(mac: string): string {
  return String(mac || "").trim().toUpperCase();
}

export function describePort(port: SerialPort): string {
  const info = typeof port.getInfo === "function" ? port.getInfo() : {};
  const vendor = info.usbVendorId !== undefined ? info.usbVendorId.toString(16).padStart(4, "0") : "?";
  const product = info.usbProductId !== undefined ? info.usbProductId.toString(16).padStart(4, "0") : "?";
  return `USB ${vendor}:${product}`;
}

export async function listAuthorizedPorts(): Promise<SerialPort[]> {
  return Array.from(await navigator.serial.getPorts());
}

export async function requestSerialPort(): Promise<SerialPort> {
  return navigator.serial.requestPort();
}

export async function inspectPort(
  port: SerialPort,
  minFlashMB: number,
  supportedChip: string,
  onLog: (message: string) => void,
): Promise<Esp32Inspection> {
  const portLabel = describePort(port);
  const transport = new Transport(port, false);
  const loader = new ESPLoader({
    transport,
    baudrate: 115200,
    terminal: createLoaderTerminal(onLog),
  });

  const chip = await loader.main();
  const mac = normalizeMacAddress(await loader.chip.readMac(loader));
  const sizeText = await loader.detectFlashSize();
  const flashBytes = sizeText
    ? loader.flashSizeBytes(sizeText as FlashSizeValues)
    : 0;
  const flashMB = flashBytes / (1024 * 1024);

  const expectedChip = String(supportedChip || "ESP32").toUpperCase();
  const chipUpper = chip.toUpperCase();
  const chipOk =
    chipUpper.includes(expectedChip) &&
    !/ESP32-(C\d|S\d|H\d|P\d)/i.test(chipUpper) &&
    !chipUpper.includes("ESP8266");
  const flashOk = flashMB >= minFlashMB;
  const macOk = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac);

  const checks: CheckResult[] = [
    {
      id: "chip",
      label: "ESP32-WROOM chip",
      ok: chipOk,
      detail: `Detected ${chip}; requires ${expectedChip}-WROOM`,
    },
    {
      id: "flash",
      label: "Flash capacity",
      ok: flashOk,
      detail: `Detected ${flashMB ? flashMB + "MB" : "unknown"}; minimum ${minFlashMB}MB`,
    },
    {
      id: "mac",
      label: "Unique MAC address",
      ok: macOk,
      detail: macOk ? mac : "Could not read a valid 6-byte MAC",
    },
  ];

  return {
    port,
    transport,
    loader,
    chip,
    mac,
    flashMB,
    checks,
    compatible: chipOk && flashOk && macOk,
    portLabel,
  };
}

export async function findCompatibleEsp32(
  ports: SerialPort[],
  minFlashMB: number,
  supportedChip: string,
  onLog: (message: string) => void,
): Promise<ScanResult> {
  const results: PortProbeResult[] = [];
  let compatible: Esp32Inspection | null = null;
  onLog(`Looping through ${ports.length} connected USB port(s)...`);

  for (let index = 0; index < ports.length; index += 1) {
    const port = ports[index];
    const portLabel = describePort(port);
    onLog(`[${index + 1}/${ports.length}] Checking ${portLabel}...`);
    try {
      const inspection = await inspectPort(
        port,
        minFlashMB,
        supportedChip,
        onLog,
      );
      results.push({ portLabel, inspection, error: null });
      if (inspection.compatible) {
        onLog(`Match found on ${portLabel}: ${inspection.chip} (${inspection.mac}).`);
        if (!compatible) compatible = inspection;
      } else {
        const failed = inspection.checks.find((check) => !check.ok);
        onLog(
          `Not a match: ${failed?.detail || "Compatibility check failed"}; closing ${portLabel}.`,
        );
        await inspection.transport.disconnect().catch(() => {});
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onLog(`Skipped ${portLabel}: ${message}`);
      results.push({ portLabel, inspection: null, error: message });
      try {
        if (port.readable || port.writable) await port.close().catch(() => {});
      } catch {
        await Promise.resolve();
      }
    }
  }

  return { compatible, scanned: ports.length, results };
}

export async function flashEsp32(
  transport: Transport,
  binary: Uint8Array,
  onProgress: (percent: number) => void,
  onLog: (message: string) => void,
): Promise<void> {
  const loader = new ESPLoader({
    transport,
    baudrate: 460800,
    terminal: createLoaderTerminal(onLog),
  });
  await loader.main();
  await loader.writeFlash({
    fileArray: [{ data: binary, address: 0x10000 }],
    flashMode: "dio",
    flashFreq: "40m",
    flashSize: "keep",
    eraseAll: false,
    compress: true,
    reportProgress: (_fileIndex, written, total) => {
      if (total > 0) onProgress(Math.round((written / total) * 100));
    },
  });
  await loader.after("hard_reset");
}

export async function sendSerialCommand(
  port: SerialPort,
  command: Record<string, unknown>,
  onLog: (message: string) => void,
): Promise<string[]> {
  if (!port.readable || !port.writable) {
    await port.open({ baudRate: 115200 });
  }
  if (!port.writable || !port.readable) {
    throw new Error("Serial port streams unavailable");
  }

  const payload = JSON.stringify(command) + "\n";
  const writer = port.writable.getWriter();
  try {
    await writer.write(new TextEncoder().encode(payload));
  } finally {
    writer.releaseLock();
  }
  onLog("Sent: " + payload.trim());

  const reader = port.readable.getReader();
  const decoder = new TextDecoder();
  const lines: string[] = [];
  let buffer = "";
  const timeout = window.setTimeout(() => {
    void reader.cancel();
  }, 3500);

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n");
      buffer = parts.pop() || "";
      for (const line of parts) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        lines.push(trimmed);
        onLog("ESP32: " + trimmed);
        if (trimmed.includes('"status":"OK"') || trimmed.startsWith("{")) {
          window.clearTimeout(timeout);
          return lines;
        }
      }
    }
  } finally {
    window.clearTimeout(timeout);
    reader.releaseLock();
    if (port.readable) await port.close().catch(() => {});
  }
  return lines;
}

export async function sendConfigOverSerial(
  port: SerialPort,
  config: { name: string; location: string; ownerId: string; ownerName: string },
  onLog: (message: string) => void,
): Promise<boolean> {
  const lines = await sendSerialCommand(
    port,
    { cmd: "SET_CONFIG", ...config },
    onLog,
  );
  return lines.some((line) => line.includes('"status":"OK"'));
}

export async function readInfoOverSerial(
  port: SerialPort,
  onLog: (message: string) => void,
): Promise<Record<string, unknown> | null> {
  const lines = await sendSerialCommand(port, { cmd: "GET_INFO" }, onLog);
  for (const line of lines) {
    try {
      return JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
  }
  return null;
}
