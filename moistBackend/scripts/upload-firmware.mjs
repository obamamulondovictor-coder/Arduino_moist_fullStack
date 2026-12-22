import { put } from "@vercel/blob";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

const [fileArg, versionArg, minFlashArg = "4", supportedChipArg = "ESP32", activateArg = "1"] =
  process.argv.slice(2);

if (!fileArg || !versionArg) {
  console.error(
    "Usage: node scripts/upload-firmware.mjs <firmware.bin> <version> [minFlashMB] [supportedChip] [activate 0|1]",
  );
  process.exit(1);
}

if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error("BLOB_READ_WRITE_TOKEN is required for Vercel Blob uploads.");
  process.exit(1);
}

const version = versionArg.trim().replace(/^v/, "");
const buffer = await readFile(path.resolve(fileArg));
const sha256 = createHash("sha256").update(buffer).digest("hex");
const pathname = `firmware/irrigation_v${version}.bin`;

const blob = await put(pathname, buffer, {
  access: "public",
  addRandomSuffix: false,
  contentType: "application/octet-stream",
});

const active = activateArg === "1";
const sql = active
  ? `UPDATE firmware_releases SET is_active = 0;\nINSERT INTO firmware_releases (version, blob_url, sha256, min_flash_mb, supported_chip, is_active) VALUES ('${version}', '${blob.url}', '${sha256}', ${Number(minFlashArg)}, '${supportedChipArg}', 1) ON DUPLICATE KEY UPDATE blob_url = VALUES(blob_url), sha256 = VALUES(sha256), min_flash_mb = VALUES(min_flash_mb), supported_chip = VALUES(supported_chip), is_active = 1;`
  : `INSERT INTO firmware_releases (version, blob_url, sha256, min_flash_mb, supported_chip, is_active) VALUES ('${version}', '${blob.url}', '${sha256}', ${Number(minFlashArg)}, '${supportedChipArg}', 0) ON DUPLICATE KEY UPDATE blob_url = VALUES(blob_url), sha256 = VALUES(sha256), min_flash_mb = VALUES(min_flash_mb), supported_chip = VALUES(supported_chip);`;

console.log(
  JSON.stringify(
    {
      version,
      pathname,
      blobUrl: blob.url,
      sha256,
      minFlashMB: Number(minFlashArg),
      supportedChip: supportedChipArg,
      isActive: active,
      sql,
    },
    null,
    2,
  ),
);
