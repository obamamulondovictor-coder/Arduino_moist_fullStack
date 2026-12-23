const os = require("os");
const db = require("../config/db");
const { ensureAuditTables } = require("./audit.service");
const { ensureNotificationTables } = require("./notification.service");

function round(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

async function tableExists(name) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [name],
  );
  return Number(rows[0]?.total || 0) > 0;
}

async function safeCount(sql, params = []) {
  try {
    const [rows] = await db.execute(sql, params);
    return Number(rows[0]?.total ?? rows[0]?.count ?? 0);
  } catch { return 0; }
}

async function getAdminOverview() {
  await ensureAuditTables().catch(() => {});
  await ensureNotificationTables().catch(() => {});

  const dbStarted = Date.now();
  let dbConnected = false;
  let dbLatencyMs = null;
  try {
    const conn = await db.getConnection();
    await conn.ping();
    conn.release();
    dbConnected = true;
    dbLatencyMs = Date.now() - dbStarted;
  } catch {
    dbConnected = false;
  }

  const now = Date.now();
  const mem = process.memoryUsage();
  const load = os.loadavg();
  const uptimeSeconds = Math.floor(process.uptime());

  // Users / sessions
  const totalUsers = await safeCount(`SELECT COUNT(*) AS total FROM auth_users`);
  const signups24h = await safeCount(`SELECT COUNT(*) AS total FROM auth_users WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`);
  const signups7d = await safeCount(`SELECT COUNT(*) AS total FROM auth_users WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`);
  const activeSessions = await safeCount(`SELECT COUNT(*) AS total FROM user_sessions WHERE revoked_at IS NULL AND expires_at > NOW()`);

  let providerBreakdown = { google: 0, github: 0, email: 0, password: 0, other: 0 };
  try {
    const [rows] = await db.execute(`SELECT provider, COUNT(*) AS total FROM auth_users GROUP BY provider`);
    for (const r of rows) {
      const k = String(r.provider || "other").toLowerCase();
      if (k in providerBreakdown) providerBreakdown[k] = Number(r.total || 0);
      else providerBreakdown.other += Number(r.total || 0);
    }
  } catch {}

  // Devices / firmware
  const totalDevices = await safeCount(`SELECT COUNT(*) AS total FROM devices`);
  const activeDevices24h = await safeCount(`SELECT COUNT(*) AS total FROM devices WHERE last_seen >= DATE_SUB(NOW(), INTERVAL 24 HOUR) OR last_seen_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`);
  const firmwareDownloads = await safeCount(`SELECT COUNT(*) AS total FROM audit_logs WHERE action = 'firmware.download' AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`);

  let activeFirmware = null;
  let backupFirmware = null;
  try {
    const [rows] = await db.execute(
      `SELECT version, sha256, status, is_active, confirmed_at, created_at FROM firmware_releases ORDER BY created_at DESC LIMIT 10`,
    );
    activeFirmware = rows.find((r) => Number(r.is_active) === 1 || r.status === "active") || null;
    backupFirmware = rows.find((r) => r.status === "backup") || null;
  } catch {}

  // DB size / tables
  let dbSizeMb = 0;
  let tables = [];
  try {
    const [sizeRows] = await db.execute(
      `SELECT ROUND(SUM(data_length + index_length) / 1024 / 1024, 2) AS size_mb
       FROM information_schema.TABLES WHERE table_schema = DATABASE()`,
    );
    dbSizeMb = Number(sizeRows[0]?.size_mb || 0);
    const [tableRows] = await db.execute(
      `SELECT table_name, table_rows, ROUND((data_length + index_length) / 1024 / 1024, 3) AS size_mb
       FROM information_schema.TABLES
       WHERE table_schema = DATABASE()
       ORDER BY (data_length + index_length) DESC`,
    );
    tables = tableRows.map((r) => ({
      name: r.TABLE_NAME || r.table_name,
      rows: Number(r.TABLE_ROWS || r.table_rows || 0),
      sizeMb: Number(r.size_mb || r.SIZE_MB || 0),
    }));
  } catch {}

  // API metrics
  const metrics = { requestRatePerMin: 0, avgResponseMs: 0, errorRate24h: 0, total24h: 0, errors24h: 0, status4xx24h: 0, status5xx24h: 0 };
  try {
    const [r] = await db.execute(`SELECT COUNT(*) AS total, AVG(duration_ms) AS avg_ms FROM api_metrics WHERE created_at >= DATE_SUB(NOW(), INTERVAL 5 MINUTE)`);
    metrics.requestRatePerMin = round(Number(r[0]?.total || 0) / 5);
    metrics.avgResponseMs = round(Number(r[0]?.avg_ms || 0));
    const [r24] = await db.execute(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) AS errors,
              SUM(CASE WHEN status_code >= 400 AND status_code < 500 THEN 1 ELSE 0 END) AS s4,
              SUM(CASE WHEN status_code >= 500 THEN 1 ELSE 0 END) AS s5
       FROM api_metrics WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`,
    );
    metrics.total24h = Number(r24[0]?.total || 0);
    metrics.errors24h = Number(r24[0]?.errors || 0);
    metrics.status4xx24h = Number(r24[0]?.s4 || 0);
    metrics.status5xx24h = Number(r24[0]?.s5 || 0);
    metrics.errorRate24h = metrics.total24h ? round((metrics.errors24h / metrics.total24h) * 100) : 0;
  } catch {}

  const notifications24h = await safeCount(`SELECT COUNT(*) AS total FROM notifications WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`);

  return {
    generatedAt: new Date().toISOString(),
    users: { total: totalUsers, activeSessions, signups24h, signups7d, providerBreakdown },
    health: {
      uptimeSeconds,
      memory: { rssMb: round(mem.rss / 1048576), heapUsedMb: round(mem.heapUsed / 1048576), heapTotalMb: round(mem.heapTotal / 1048576) },
      cpuLoad: load.map((v) => round(v)),
      requestRatePerMin: metrics.requestRatePerMin,
      avgResponseMs: metrics.avgResponseMs,
      errorRate24h: metrics.errorRate24h,
      status4xx24h: metrics.status4xx24h,
      status5xx24h: metrics.status5xx24h,
      requests24h: metrics.total24h,
    },
    usage: { totalDevices, activeDevices24h, firmwareDownloads, notifications24h, activeFirmware, backupFirmware },
    database: { connected: dbConnected, latencyMs: dbLatencyMs, sizeMb: dbSizeMb, tables },
  };
}

async function getAdminFailures({ limit = 50, offset = 0 } = {}) {
  await ensureAuditTables().catch(() => {});
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
  const safeOffset = Math.max(0, Number(offset) || 0);

  let apiErrors = [];
  try {
    const [rows] = await db.execute(
      `SELECT id, method, route, status_code, duration_ms, created_at
       FROM api_metrics WHERE status_code >= 400 ORDER BY created_at DESC LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    );
    apiErrors = rows.map((r) => ({ id: Number(r.id), method: r.method, route: r.route, statusCode: Number(r.status_code), durationMs: Number(r.duration_ms), createdAt: r.created_at, kind: "api_error" }));
  } catch {}

  let auditFailures = [];
  try {
    const [rows] = await db.execute(
      `SELECT id, action, status, message, actor_email, target_type, target_id, created_at
       FROM audit_logs WHERE status = 'error' OR action LIKE '%fail%' OR action LIKE '%rate_limit%'
       ORDER BY created_at DESC LIMIT ${safeLimit}`,
    );
    auditFailures = rows.map((r) => ({ id: Number(r.id), action: r.action, status: r.status, message: r.message, actorEmail: r.actor_email, targetType: r.target_type, targetId: r.target_id, createdAt: r.created_at, kind: "audit" }));
  } catch {}

  return { apiErrors, auditFailures };
}

async function getAdminUsers({ limit = 50, offset = 0, q = "" } = {}) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const search = String(q || "").trim().toLowerCase();
  const where = search ? `WHERE LOWER(email) LIKE ? OR LOWER(full_name) LIKE ?` : "";
  const params = search ? [`%${search}%`, `%${search}%`] : [];
  const [rows] = await db.execute(
    `SELECT u.user_id, u.email, u.full_name, u.role, u.provider, u.last_login_at, u.created_at,
            (SELECT COUNT(*) FROM devices d WHERE d.owner_user_id = u.user_id) AS device_count
     FROM auth_users u ${where}
     ORDER BY u.created_at DESC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params,
  );
  const [countRows] = await db.execute(
    `SELECT COUNT(*) AS total FROM auth_users ${search ? "WHERE LOWER(email) LIKE ? OR LOWER(full_name) LIKE ?" : ""}`,
    params,
  );
  return {
    total: Number(countRows[0]?.total || 0),
    items: rows.map((r) => ({
      id: r.user_id,
      email: r.email,
      displayName: r.full_name || "",
      role: r.role || "user",
      lastLoginProvider: r.provider || null,
      deviceCount: Number(r.device_count || 0),
      lastLoginAt: r.last_login_at,
      createdAt: r.created_at,
    })),
  };
}

module.exports = { getAdminOverview, getAdminFailures, getAdminUsers };
