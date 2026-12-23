import { fetchFirmwareBinary } from "../services/api.ts";
import type { FirmwareRelease } from "./defaults.ts";

const CACHE_NAME = "esp32-firmware-cache";
const MANIFEST_KEY = "agrisense-firmware-manifest";

export interface FirmwareBinary {
  data: Uint8Array;
  version: string;
  sha256: string;
  fromCache: boolean;
}

function cacheKey(release: FirmwareRelease): string {
  return `/firmware/${release.version}/${release.sha256.toLowerCase()}`;
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      "Secure context required (HTTPS or localhost) to verify firmware SHA-256.",
    );
  }
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function pruneStaleCache(activeKey: string): Promise<void> {
  if (!("caches" in window)) return;
  const cache = await caches.open(CACHE_NAME);
  const keys = await cache.keys();
  for (const request of keys) {
    if (request.url.endsWith(activeKey)) continue;
    await cache.delete(request);
  }
}

export async function loadFirmwareBinary(
  release: FirmwareRelease,
  onLog?: (message: string) => void,
): Promise<FirmwareBinary> {
  const key = cacheKey(release);

  if ("caches" in window) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(key);
    if (cached) {
      const buffer = await cached.arrayBuffer();
      const hash = await sha256Hex(buffer);
      if (hash === release.sha256.toLowerCase()) {
        onLog?.(
          `Offline-ready firmware v${release.version} loaded from browser cache (SHA-256 verified).`,
        );
        await pruneStaleCache(key);
        return {
          data: new Uint8Array(buffer),
          version: release.version,
          sha256: hash,
          fromCache: true,
        };
      }
      await cache.delete(key);
      onLog?.("Cached firmware hash mismatch; downloading again.");
    }
  }

  onLog?.(`Downloading firmware v${release.version} from private Vercel Blob...`);
  const buffer = await fetchFirmwareBinary();
  const hash = await sha256Hex(buffer);
  if (hash !== release.sha256.toLowerCase()) {
    throw new Error(
      `Firmware integrity check failed: expected ${release.sha256.slice(0, 12)}..., got ${hash.slice(0, 12)}...`,
    );
  }

  if ("caches" in window) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(
      key,
      new Response(buffer.slice(0), {
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Firmware-Version": release.version,
          "X-Firmware-Sha256": hash,
        },
      }),
    );
    await pruneStaleCache(key);
    onLog?.("Offline-ready firmware cached in browser.");
  }

  return {
    data: new Uint8Array(buffer),
    version: release.version,
    sha256: hash,
    fromCache: false,
  };
}

export function saveCachedManifest(release: FirmwareRelease): void {
  localStorage.setItem(MANIFEST_KEY, JSON.stringify(release));
}

export function readCachedManifest(): FirmwareRelease | null {
  try {
    const raw = localStorage.getItem(MANIFEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FirmwareRelease;
    if (!parsed.version || !parsed.sha256) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function isFirmwareCached(release: FirmwareRelease): Promise<boolean> {
  if (!("caches" in window)) return false;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(cacheKey(release));
  if (!cached) return false;
  const buffer = await cached.arrayBuffer();
  return (await sha256Hex(buffer)) === release.sha256.toLowerCase();
}

export async function clearFirmwareCache(): Promise<void> {
  localStorage.removeItem(MANIFEST_KEY);
  if ("caches" in window) await caches.delete(CACHE_NAME);
}
