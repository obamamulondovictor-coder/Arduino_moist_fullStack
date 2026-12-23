const db = require("../config/db");

const CREATE_NOTIFICATIONS = `CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  device_mac VARCHAR(32) NULL,
  type VARCHAR(40) NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'info',
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  metadata_json JSON NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notifications_user_created (user_id, created_at),
  KEY idx_notifications_user_read (user_id, is_read)
)`;

const CREATE_NOTIFICATION_PREFERENCES = `CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id VARCHAR(100) PRIMARY KEY,
  in_app_enabled TINYINT(1) NOT NULL DEFAULT 1,
  email_enabled TINYINT(1) NOT NULL DEFAULT 1,
  push_enabled TINYINT(1) NOT NULL DEFAULT 0,
  notify_pump_events TINYINT(1) NOT NULL DEFAULT 1,
  notify_firmware_updates TINYINT(1) NOT NULL DEFAULT 1,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`;

const clientsByUser = new Map();

async function ensureNotificationTables() {
  await db.execute(CREATE_NOTIFICATIONS);
  await db.execute(CREATE_NOTIFICATION_PREFERENCES);
}

function safeJson(value) {
  try { return JSON.stringify(value ?? null); } catch { return null; }
}

function parseJson(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return null; }
}

async function getPreferences(userId) {
  await ensureNotificationTables();
  const [rows] = await db.execute(`SELECT * FROM notification_preferences WHERE user_id = ?`, [userId]);
  const r = rows[0];
  if (!r) return { userId, inAppEnabled: true, emailEnabled: true, pushEnabled: false, notifyPumpEvents: true, notifyFirmwareUpdates: true };
  return {
    userId,
    inAppEnabled: Boolean(r.in_app_enabled),
    emailEnabled: Boolean(r.email_enabled),
    pushEnabled: Boolean(r.push_enabled),
    notifyPumpEvents: Boolean(r.notify_pump_events),
    notifyFirmwareUpdates: Boolean(r.notify_firmware_updates),
  };
}

async function upsertPreferences(userId, patch = {}) {
  await ensureNotificationTables();
  const current = await getPreferences(userId);
  const next = {
    inAppEnabled: patch.inAppEnabled ?? current.inAppEnabled,
    emailEnabled: patch.emailEnabled ?? current.emailEnabled,
    pushEnabled: patch.pushEnabled ?? current.pushEnabled,
    notifyPumpEvents: patch.notifyPumpEvents ?? current.notifyPumpEvents,
    notifyFirmwareUpdates: patch.notifyFirmwareUpdates ?? current.notifyFirmwareUpdates,
  };
  await db.execute(
    `INSERT INTO notification_preferences (user_id, in_app_enabled, email_enabled, push_enabled, notify_pump_events, notify_firmware_updates)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
      in_app_enabled=VALUES(in_app_enabled), email_enabled=VALUES(email_enabled), push_enabled=VALUES(push_enabled),
      notify_pump_events=VALUES(notify_pump_events), notify_firmware_updates=VALUES(notify_firmware_updates)`,
    [userId, next.inAppEnabled ? 1 : 0, next.emailEnabled ? 1 : 0, next.pushEnabled ? 1 : 0, next.notifyPumpEvents ? 1 : 0, next.notifyFirmwareUpdates ? 1 : 0],
  );
  return getPreferences(userId);
}

function publishToUser(userId, event, payload) {
  const set = clientsByUser.get(String(userId));
  if (!set) return;
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) {
    try { res.write(data); } catch { set.delete(res); }
  }
}

function subscribeUser(userId, res) {
  const key = String(userId);
  if (!clientsByUser.has(key)) clientsByUser.set(key, new Set());
  clientsByUser.get(key).add(res);
  const keep = setInterval(() => { try { res.write(": keep-alive\n\n"); } catch {} }, 25000);
  const cleanup = () => { clearInterval(keep); const s = clientsByUser.get(key); if (s) { s.delete(res); if (!s.size) clientsByUser.delete(key); } };
  res.on("close", cleanup); res.on("error", cleanup);
  return cleanup;
}

async function createNotification(input) {
  await ensureNotificationTables();
  const prefs = await getPreferences(input.userId).catch(() => null);
  if (input.type === "pump_on" || input.type === "pump_off") {
    if (prefs && !prefs.notifyPumpEvents) return null;
  }
  if (input.type === "firmware_update") {
    if (prefs && !prefs.notifyFirmwareUpdates) return null;
  }
  const [result] = await db.execute(
    `INSERT INTO notifications (user_id, device_mac, type, severity, title, message, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [input.userId, input.deviceMac || null, String(input.type).slice(0, 40), String(input.severity || "info").slice(0, 20), String(input.title).slice(0, 255), String(input.message || "").slice(0, 4000), safeJson(input.metadata || null)],
  );
  const row = {
    id: Number(result.insertId),
    userId: input.userId,
    deviceMac: input.deviceMac || null,
    type: input.type,
    severity: input.severity || "info",
    title: input.title,
    message: input.message,
    metadata: input.metadata || null,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  if (!prefs || prefs.inAppEnabled) publishToUser(input.userId, "notification:new", row);

  // Optional email delivery (never block caller)
  if (prefs?.emailEnabled && process.env.RESEND_API_KEY && (input.type === "firmware_update" || input.severity === "critical" || input.type === "pump_on" || input.type === "pump_off")) {
    void (async () => {
      try {
        const [users] = await db.execute(`SELECT email FROM auth_users WHERE user_id = ? LIMIT 1`, [input.userId]);
        const to = users?.[0]?.email;
        if (!to) return;
        const from = process.env.EMAIL_FROM || "AgriSense <onboarding@resend.dev>";
        const resp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [to], subject: `[AgriSense] ${row.title}`, text: row.message, html: `<p>${String(row.message).replace(/</g, "&lt;")}</p>` }),
        });
        if (!resp.ok) throw new Error("email status " + resp.status);
      } catch (e) {
        try {
          const { recordAudit } = require("./audit.service");
          await recordAudit({ id: input.userId }, { action: "notification.email_failed", targetType: "notification", targetId: row.id, status: "error", message: e.message });
        } catch {}
      }
    })();
  }
  return row;
}

async function listNotifications(userId, { unreadOnly = false, limit = 20, offset = 0 } = {}) {
  await ensureNotificationTables();
  const safeLimit = Math.max(1, Math.min(Number(limit) || 20, 100));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const where = "WHERE user_id = ?" + (unreadOnly ? " AND is_read = 0" : "");
  const [rows] = await db.execute(
    `SELECT id, user_id, device_mac, type, severity, title, message, metadata_json, is_read, created_at
     FROM notifications ${where} ORDER BY created_at DESC LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    [userId],
  );
  const [[countRow]] = await db.execute(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread FROM notifications WHERE user_id = ?`,
    [userId],
  );
  return {
    unreadCount: Number(countRow?.unread || 0),
    total: Number(countRow?.total || 0),
    items: rows.map((r) => ({
      id: Number(r.id), userId: r.user_id, deviceMac: r.device_mac, type: r.type, severity: r.severity,
      title: r.title, message: r.message, metadata: parseJson(r.metadata_json), isRead: Boolean(r.is_read), createdAt: r.created_at,
    })),
  };
}

async function markRead(userId, id) {
  await ensureNotificationTables();
  const [rows] = await db.execute(`SELECT user_id FROM notifications WHERE id = ? LIMIT 1`, [Number(id)]);
  if (!rows[0]) return { notFound: true };
  if (String(rows[0].user_id) !== String(userId)) return { forbidden: true };
  await db.execute(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`, [Number(id), userId]);
  return { ok: true };
}

async function markAllRead(userId) {
  await ensureNotificationTables();
  await db.execute(`UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0`, [userId]);
  return { ok: true };
}

async function getNotificationStats24h() {
  await ensureNotificationTables();
  const [rows] = await db.execute(`SELECT COUNT(*) AS total FROM notifications WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`);
  let emailDeliveryFailures24h = 0;
  try {
    const [r2] = await db.execute(`SELECT COUNT(*) AS total FROM audit_logs WHERE action = 'notification.email_failed' AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`);
    emailDeliveryFailures24h = Number(r2[0]?.total || 0);
  } catch {}
  return { delivered24h: Number(rows[0]?.total || 0), emailDeliveryFailures24h };
}

module.exports = {
  CREATE_NOTIFICATIONS,
  CREATE_NOTIFICATION_PREFERENCES,
  ensureNotificationTables,
  getPreferences,
  upsertPreferences,
  createNotification,
  listNotifications,
  markRead,
  markAllRead,
  subscribeUser,
  publishToUser,
  getNotificationStats24h,
};
