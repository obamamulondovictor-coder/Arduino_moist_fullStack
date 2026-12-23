import "dotenv/config";
import { put } from "@vercel/blob";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import mysql from "mysql2/promise";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positionals = args.filter((a) => !a.startsWith("--"));
const flagValue = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith("--")
    ? args[index + 1]
    : fallback;
};

const [fileArg, versionArg, channelArg] = positionals;
const force = flags.has("--force");
const dryRun = flags.has("--dry-run");
const activate = !flags.has("--no-activate");
const minFlashMB = Number(flagValue("--min-flash-mb", "4"));
const supportedChip = flagValue("--supported-chip", "ESP32");
const shortSha = flagValue("--sha", "").replace(/[^a-f0-9]/gi, "").toLowerCase().slice(0, 8);

if (!fileArg) {
  console.error(
    "Usage: node scripts/upload-firmware.mjs <firmware.bin> [version] [channel] [--force] [--dry-run] [--sha a1b2c3d] [--min-flash-mb 4] [--supported-chip ESP32] [--no-activate]",
  );
  process.exit(1);
}

const filename = path.basename(fileArg);
const parsed = filename.match(
  /^agrisense-esp32wroom-(v?\d+\.\d+\.\d+(?:-[a-z0-9.]+)?)-([a-z0-9]+)(?:-([a-f0-9]{6,8}))?\.bin$/i,
);
const versionRaw = versionArg || parsed?.[1] || "";
const channelRaw = channelArg || parsed?.[2] || "prod";
const version = /^v/i.test(versionRaw) ? versionRaw.toLowerCase() : `v${versionRaw.toLowerCase()}`;
const channel = channelRaw.toLowerCase();
const suffix = shortSha || parsed?.[3]?.toLowerCase() || "";
const releaseFilename = `agrisense-esp32wroom-${version}-${channel}${suffix ? `-${suffix}` : ""}.bin`;
const pathname = `firmware/esp32wroom/${version}/${releaseFilename}`;

const buffer = await readFile(path.resolve(fileArg));
const sha256 = createHash("sha256").update(buffer).digest("hex");
const sizeBytes = buffer.length;

let db = null;
async function getDb() {
  if (db) return db;
  db = await mysql.createConnection({
    host: process.env.MYSQL_HOST || "localhost",
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || "soilSystem",
    password: process.env.MYSQL_PASS || "",
    database: process.env.MYSQL_DATABASE || "soilSystemDB",
  });
  return db;
}

const manifest = {
  version,
  channel,
  pathname,
  filename: releaseFilename,
  sha256,
  sizeBytes,
  minFlashMB,
  supportedChip,
  access: "private",
  downloadUrl: "/api/firmware/latest.bin",
};

let matching = null;
try {
  const connection = await getDb();
  const [rows] = await connection.execute(
    "SELECT version, channel, pathname, sha256, is_active FROM firmware_releases WHERE version = ? LIMIT 1",
    [version],
  );
  matching = rows[0] || null;
} catch (error) {
  if (!dryRun && !force) {
    console.error("Database check failed; refusing to upload without idempotency check:", error.message);
    process.exit(1);
  }
  console.warn("Database check skipped:", error.message);
}

const unchanged =
  matching &&
  matching.sha256 === sha256 &&
  matching.pathname === pathname &&
  (activate ? Number(matching.is_active) === 1 : true);

if (unchanged && !force) {
  console.log("Already up to date (skipping upload)");
  console.log(JSON.stringify(manifest, null, 2));
  await db?.end();
  process.exit(0);
}

if (dryRun) {
  console.log(force ? "Dry run (force re-upload planned)" : "Dry run (upload planned)");
  console.log(JSON.stringify(manifest, null, 2));
  await db?.end();
  process.exit(0);
}

if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error("BLOB_READ_WRITE_TOKEN is required for private Vercel Blob uploads.");
  await db?.end();
  process.exit(1);
}

const blob = await put(pathname, buffer, {
  access: "private",
  addRandomSuffix: false,
  contentType: "application/octet-stream",
  token: process.env.BLOB_READ_WRITE_TOKEN,
});

const connection = await getDb();
await connection.beginTransaction();
try {
  if (activate) {
    await connection.execute("UPDATE firmware_releases SET is_active = 0");
  }
  await connection.execute(
    `INSERT INTO firmware_releases
       (version, channel, pathname, blob_url, sha256, size_bytes, min_flash_mb, supported_chip, is_active)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       channel = VALUES(channel),
       pathname = VALUES(pathname),
       blob_url = NULL,
       sha256 = VALUES(sha256),
       size_bytes = VALUES(size_bytes),
       min_flash_mb = VALUES(min_flash_mb),
       supported_chip = VALUES(supported_chip),
       is_active = IF(VALUES(is_active) = 1, 1, is_active)`,
    [
      version,
      channel,
      blob.pathname || pathname,
      sha256,
      sizeBytes,
      minFlashMB,
      supportedChip,
      activate ? 1 : 0,
    ],
  );
  await connection.commit();
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  await connection.end();
}

console.log("Uploaded private firmware release");
console.log(JSON.stringify(manifest, null, 2));
