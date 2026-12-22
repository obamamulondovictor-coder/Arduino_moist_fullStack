const db = require("../config/db");

async function getLatestRelease() {
  const [rows] = await db.execute(
    `SELECT version, blob_url, sha256, min_flash_mb, supported_chip
     FROM firmware_releases
     WHERE is_active = 1
     ORDER BY created_at DESC
     LIMIT 1`
  );
  if (!rows.length) return null;
  const row = rows[0];
  return {
    version: row.version,
    blobUrl: row.blob_url,
    sha256: row.sha256,
    minFlashMB: Number(row.min_flash_mb) || 4,
    supportedChip: row.supported_chip || "ESP32",
  };
}

async function downloadActiveFirmware() {
  const release = await getLatestRelease();
  if (!release) return null;
  const response = await fetch(release.blobUrl);
  if (!response.ok) {
    throw new Error("Firmware blob download failed: " + response.status);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    release,
    buffer,
    contentType: response.headers.get("content-type") || "application/octet-stream",
  };
}

module.exports = { getLatestRelease, downloadActiveFirmware };
