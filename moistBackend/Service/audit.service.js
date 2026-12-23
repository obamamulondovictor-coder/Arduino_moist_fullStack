const db = require("../config/db");

const CREATE_AUDIT_LOGS = `CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(100) NULL,
  actor_email VARCHAR(255) NULL,
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(50) NULL,
  target_id VARCHAR(100) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ok',
  message VARCHAR(500) NULL,
  metadata_json JSON NULL,
  ip_address VARCHAR(100) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_logs_created (created_at),
  KEY idx_audit_logs_user (user_id),
  KEY idx_audit_logs_action (action)
)`;

const CREATE_API_METRICS = `CREATE TABLE IF NOT EXISTS api_metrics (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  method VARCHAR(10) NOT NULL,
  route VARCHAR(255) NOT NULL,
  status_code INT NOT NULL,
  duration_ms INT NOT NULL,
  user_id VARCHAR(100) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_api_metrics_created (created_at),
  KEY idx_api_metrics_route (route, created_at),
  KEY idx_api_metrics_status (status_code, created_at)
)`;

async function ensureAuditTables() {
  await db.execute(CREATE_AUDIT_LOGS);
  await db.execute(CREATE_API_METRICS);
}

function safeJson(value) {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return JSON.stringify({ note: "unserializable" });
  }
}

async function recordAudit(reqOrUser, event = {}) {
  try {
    await ensureAuditTables();
    const req = reqOrUser?.headers ? reqOrUser : null;
    const actor = req?.authUser || reqOrUser || {};
    const ip = req ? String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim().slice(0, 100) : null;
    await db.execute(
      `INSERT INTO audit_logs (user_id, actor_email, action, target_type, target_id, status, message, metadata_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        actor.id || null,
        actor.email || null,
        String(event.action || "unknown").slice(0, 100),
        event.targetType ? String(event.targetType).slice(0, 50) : null,
        event.targetId != null ? String(event.targetId).slice(0, 100) : null,
        String(event.status || "ok").slice(0, 20),
        event.message ? String(event.message).slice(0, 500) : null,
        safeJson(event.metadata || null),
        ip,
      ],
    );
  } catch (error) {
    console.error("audit log skipped:", error.message);
  }
}

async function recordApiMetric({ method, route, statusCode, durationMs, userId }) {
  try {
    await ensureAuditTables();
    await db.execute(
      `INSERT INTO api_metrics (method, route, status_code, duration_ms, user_id)
       VALUES (?, ?, ?, ?, ?)`,
      [String(method || "GET").slice(0, 10), String(route || "/").slice(0, 255), Number(statusCode) || 0, Math.max(0, Math.round(Number(durationMs) || 0)), userId || null],
    );
  } catch (error) {
    // avoid log storms; metrics are best-effort
    if (process.env.NODE_ENV !== "production") console.error("api metric skipped:", error.message);
  }
}

async function getAuditLogs({ limit = 50, offset = 0, action, status } = {}) {
  await ensureAuditTables();
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const where = [];
  const params = [];
  if (action) { where.push("action = ?"); params.push(String(action).slice(0, 100)); }
  if (status) { where.push("status = ?"); params.push(String(status).slice(0, 20)); }
  const sqlWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows] = await db.execute(
    `SELECT id, user_id, actor_email, action, target_type, target_id, status, message, metadata_json, created_at
     FROM audit_logs ${sqlWhere}
     ORDER BY created_at DESC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    userId: r.user_id,
    actorEmail: r.actor_email,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    status: r.status,
    message: r.message,
    metadata: (() => { try { return r.metadata_json ? JSON.parse(r.metadata_json) : null; } catch { return null; } })(),
    createdAt: r.created_at,
  }));
}

module.exports = { CREATE_AUDIT_LOGS, CREATE_API_METRICS, ensureAuditTables, recordAudit, recordApiMetric, getAuditLogs };
