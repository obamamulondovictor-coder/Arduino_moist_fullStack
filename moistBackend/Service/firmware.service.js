const { Readable } = require("stream");
const crypto = require("crypto");
const { get, put, del } = require("@vercel/blob");
const db = require("../config/db");

function toNodeStream(stream) {
  if (!stream) return Readable.from([]);
  return typeof stream.pipe === "function" ? stream : Readable.fromWeb(stream);
}

const FIRMWARE_PATHNAME_PATTERN = /^firmware\/esp32wroom\/[a-z0-9._-]+\/[a-z0-9._-]+\.bin$/i;
const VERSION_PATTERN = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;

function normalizeVersion(input) {
  const raw = String(input || "").trim();
  const v = raw.startsWith("v") ? raw : `v${raw}`;
  if (!VERSION_PATTERN.test(v)) {
    const err = new Error("Version must be semver like v1.2.0");
    err.statusCode = 400;
    throw err;
  }
  return v;
}

function releaseFilename(version, channel = "prod") {
  return `agrisense-esp32wroom-${version}-${channel}.bin`;
}

function releasePathname(version, channel = "prod") {
  return `firmware/esp32wroom/${version}/${releaseFilename(version, channel)}`;
}

function isValidBlobPathname(pathname) {
  if (
    typeof pathname !== "string" ||
    !pathname ||
    /%|^https?:/.test(pathname) ||
    !FIRMWARE_PATHNAME_PATTERN.test(pathname)
  ) {
    return false;
  }
  try {
    return (
      decodeURIComponent(new URL("https://blob.invalid/" + pathname).pathname) ===
      "/" + pathname
    );
  } catch {
    return false;
  }
}

function mapRelease(row) {
  if (!row) return null;
  return {
    id: row.id,
    version: row.version,
    channel: row.channel || "prod",
    pathname: row.pathname || null,
    blobUrl: row.blob_url || null,
    sha256: row.sha256,
    sizeBytes: Number(row.size_bytes || 0),
    minFlashMB: Number(row.min_flash_mb) || 4,
    supportedChip: row.supported_chip || "ESP32",
    status: row.status || (row.is_active ? "active" : "backup"),
    isActive: Boolean(row.is_active),
    originalName: row.original_name || null,
    uploadedBy: row.uploaded_by || null,
    confirmedAt: row.confirmed_at || null,
    patchNotes: row.patch_notes || null,
    createdAt: row.created_at || null,
    downloadUrl: "/api/firmware/latest.bin",
  };
}

async function getLatestRelease() {
  const [rows] = await db.execute(
    `SELECT id, version, channel, pathname, blob_url, sha256, size_bytes, min_flash_mb, supported_chip, status, is_active, original_name, uploaded_by, confirmed_at, patch_notes, created_at
     FROM firmware_releases
     WHERE is_active = 1
     ORDER BY created_at DESC
     LIMIT 1`,
  );
  return mapRelease(rows[0]);
}

async function getReleaseById(id) {
  const [rows] = await db.execute(
    `SELECT id, version, channel, pathname, blob_url, sha256, size_bytes, min_flash_mb, supported_chip, status, is_active, original_name, uploaded_by, confirmed_at, patch_notes, created_at
     FROM firmware_releases WHERE id = ? LIMIT 1`,
    [Number(id)],
  );
  return mapRelease(rows[0]);
}

async function listReleases() {
  const [rows] = await db.execute(
    `SELECT id, version, channel, pathname, blob_url, sha256, size_bytes, min_flash_mb, supported_chip, status, is_active, original_name, uploaded_by, confirmed_at, patch_notes, created_at
     FROM firmware_releases
     ORDER BY is_active DESC, created_at DESC, id DESC`,
  );
  return rows.map(mapRelease);
}

async function canReadBlob(userId, pathname) {
  if (!userId || !isValidBlobPathname(pathname)) return false;
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total FROM firmware_releases
     WHERE is_active = 1 AND pathname = ?`,
    [pathname],
  );
  return Number(rows[0]?.total || 0) > 0;
}

async function readPrivateBlob(pathname) {
  if (!isValidBlobPathname(pathname)) {
    throw Object.assign(new Error("Invalid firmware pathname"), { statusCode: 400 });
  }
  const options = { access: "private" };
  const token = process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_READ_ONLY_TOKEN;
  if (token) options.token = token;
  const result = await get(pathname, options);
  if (result?.statusCode !== 200) {
    throw Object.assign(new Error("Firmware blob not found"), { statusCode: 404 });
  }
  return result;
}

async function downloadActiveFirmware() {
  const release = await getLatestRelease();
  if (!release) return null;
  if (release.pathname) {
    const result = await readPrivateBlob(release.pathname);
    return {
      release,
      stream: toNodeStream(result.stream),
      contentType: result.blob?.contentType || "application/octet-stream",
      filename: release.pathname.split("/").pop(),
    };
  }
  if (release.blobUrl) {
    const response = await fetch(release.blobUrl);
    if (!response.ok) {
      throw new Error("Firmware blob download failed: " + response.status);
    }
    return {
      release,
      stream: toNodeStream(response.body),
      contentType: response.headers.get("content-type") || "application/octet-stream",
      filename: `agrisense-esp32wroom-${release.version}-${release.channel}.bin`,
    };
  }
  throw Object.assign(new Error("No firmware blob configured"), { statusCode: 404 });
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function withTransaction(work) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    try { await conn.rollback(); } catch {}
    throw error;
  } finally {
    conn.release();
  }
}

async function uploadRelease({ versionInput, channel = "prod", buffer, originalName, uploadedBy, patchNotes }) {
  const version = normalizeVersion(versionInput);
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw Object.assign(new Error("A non-empty .bin file is required"), { statusCode: 400 });
  }
  if (buffer.length > 8 * 1024 * 1024) {
    throw Object.assign(new Error("Firmware file too large"), { statusCode: 413 });
  }
  const digest = sha256(buffer);
  const pathname = releasePathname(version, channel);
  const filename = releaseFilename(version, channel);

  const [existingRows] = await db.execute(
    `SELECT id, version, pathname, sha256, status, is_active FROM firmware_releases WHERE version = ? LIMIT 1`,
    [version],
  );
  const existing = existingRows[0] || null;
  if (existing && String(existing.sha256).toLowerCase() === digest && existing.pathname === pathname) {
    return { skipped: true, reason: "Already up to date", release: await getReleaseById(existing.id) };
  }
  if (existing && Number(existing.is_active) === 1) {
    throw Object.assign(new Error("Active release version is immutable; upload a new version"), { statusCode: 409 });
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    throw Object.assign(new Error("BLOB_READ_WRITE_TOKEN is not configured"), { statusCode: 503 });
  }

  let blob;
  try {
    blob = await put(pathname, buffer, {
      access: "private",
      addRandomSuffix: false,
      contentType: "application/octet-stream",
      token,
      allowOverwrite: true,
    });
  } catch (error) {
    const err = new Error("Firmware blob upload failed");
    err.statusCode = 502;
    throw err;
  }

  try {
    const release = await withTransaction(async (conn) => {
      const [activeRows] = await conn.execute(
        `SELECT id FROM firmware_releases WHERE is_active = 1 FOR UPDATE`,
      );
      const hasActive = activeRows.length > 0;
      // New upload becomes staging when there is already an active release; otherwise active.
      const nextStatus = hasActive ? "staging" : "active";
      const nextIsActive = hasActive ? 0 : 1;

      await conn.execute(
        `INSERT INTO firmware_releases
          (version, channel, pathname, blob_url, sha256, size_bytes, min_flash_mb, supported_chip, status, is_active, original_name, uploaded_by, confirmed_at, patch_notes)
         VALUES (?, ?, ?, NULL, ?, ?, 4, 'ESP32', ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          channel = VALUES(channel),
          pathname = VALUES(pathname),
          blob_url = NULL,
          sha256 = VALUES(sha256),
          size_bytes = VALUES(size_bytes),
          min_flash_mb = VALUES(min_flash_mb),
          supported_chip = VALUES(supported_chip),
          status = VALUES(status),
          is_active = VALUES(is_active),
          original_name = VALUES(original_name),
          uploaded_by = VALUES(uploaded_by),
          confirmed_at = VALUES(confirmed_at),
          patch_notes = VALUES(patch_notes)`,
        [
          version,
          channel,
          pathname,
          digest,
          buffer.length,
          nextStatus,
          nextIsActive,
          originalName ? String(originalName).slice(0, 255) : filename,
          uploadedBy || null,
          nextStatus === "active" ? new Date() : null,
          patchNotes ? String(patchNotes).slice(0, 2000) : null,
        ],
      );

      const [rows] = await conn.execute(
        `SELECT id FROM firmware_releases WHERE version = ? LIMIT 1`,
        [version],
      );
      return rows[0];
    });
    const saved = await getReleaseById(release.id);
    return { skipped: false, release: saved, uploaded: { pathname: blob.pathname || pathname, filename, sha256: digest } };
  } catch (error) {
    try { await del(pathname, { token }); } catch {}
    throw error;
  }
}

async function confirmRelease(id) {
  return withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      `SELECT id, version, status, is_active FROM firmware_releases WHERE id = ? FOR UPDATE`,
      [Number(id)],
    );
    const target = rows[0];
    if (!target) throw Object.assign(new Error("Firmware release not found"), { statusCode: 404 });
    if (String(target.status) === "backup") {
      throw Object.assign(new Error("Cannot confirm a backup release; use rollback"), { statusCode: 400 });
    }

    const [activeRows] = await conn.execute(
      `SELECT id FROM firmware_releases WHERE is_active = 1 AND id <> ? FOR UPDATE`,
      [Number(id)],
    );
    for (const row of activeRows) {
      await conn.execute(
        `UPDATE firmware_releases SET status = 'backup', is_active = 0 WHERE id = ?`,
        [row.id],
      );
    }
    await conn.execute(
      `UPDATE firmware_releases SET status = 'active', is_active = 1, confirmed_at = NOW() WHERE id = ?`,
      [Number(id)],
    );
    // demote any other non-backup non-target active-ish leftovers
    await conn.execute(
      `UPDATE firmware_releases SET is_active = 0, status = CASE WHEN status='backup' THEN 'backup' ELSE 'staging' END WHERE id <> ? AND is_active = 1`,
      [Number(id)],
    );
    const [out] = await conn.execute(`SELECT id FROM firmware_releases WHERE is_active = 1`);
    if (out.length !== 1) throw new Error("Release activation invariant failed");
    return true;
  }).then(async () => ({ release: await getReleaseById(id), releases: await listReleases() }));
}

async function rollbackToBackup() {
  return withTransaction(async (conn) => {
    const [activeRows] = await conn.execute(
      `SELECT id, version FROM firmware_releases WHERE is_active = 1 FOR UPDATE`,
    );
    if (activeRows.length !== 1) {
      throw Object.assign(new Error("A single active release is required for rollback"), { statusCode: 409 });
    }
    const [backupRows] = await conn.execute(
      `SELECT id, version, created_at FROM firmware_releases WHERE status = 'backup' ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
    );
    const backup = backupRows[0];
    if (!backup) throw Object.assign(new Error("No backup release available"), { statusCode: 404 });

    await conn.execute(
      `UPDATE firmware_releases SET status = 'backup', is_active = 0 WHERE id = ?`,
      [activeRows[0].id],
    );
    await conn.execute(
      `UPDATE firmware_releases SET status = 'active', is_active = 1, confirmed_at = NOW() WHERE id = ?`,
      [backup.id],
    );
    return backup.id;
  }).then(async (backupId) => ({ release: await getReleaseById(backupId), releases: await listReleases() }));
}

async function deleteBackup(id) {
  const release = await getReleaseById(id);
  if (!release) throw Object.assign(new Error("Firmware release not found"), { statusCode: 404 });
  if (release.isActive || release.status === "active") {
    throw Object.assign(new Error("Cannot delete the active firmware release"), { statusCode: 400 });
  }
  if (release.status !== "backup") {
    throw Object.assign(new Error("Only backup releases can be deleted"), { statusCode: 400 });
  }
  const [activeRows] = await db.execute(
    `SELECT id FROM firmware_releases WHERE is_active = 1 AND status = 'active' LIMIT 2`,
  );
  if (activeRows.length !== 1) {
    throw Object.assign(new Error("Delete blocked: a confirmed active release is required"), { statusCode: 409 });
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (release.pathname && token) {
    try {
      await del(release.pathname, { token });
    } catch (error) {
      const err = new Error("Failed to delete backup blob");
      err.statusCode = 502;
      throw err;
    }
  }

  await db.execute(`DELETE FROM firmware_releases WHERE id = ? AND is_active = 0`, [Number(id)]);
  return { deleted: true, id: Number(id), releases: await listReleases() };
}

module.exports = {
  VERSION_PATTERN,
  normalizeVersion,
  releaseFilename,
  releasePathname,
  isValidBlobPathname,
  getLatestRelease,
  getReleaseById,
  listReleases,
  canReadBlob,
  readPrivateBlob,
  downloadActiveFirmware,
  uploadRelease,
  confirmRelease,
  rollbackToBackup,
  deleteBackup,
  sha256,
};
