const crypto = require("crypto");
const express = require("express");
const deviceService = require("../Service/device.service");
const firmwareService = require("../Service/firmware.service");
const authService = require("../Service/auth.service");
const {
  authenticate,
  requireAdmin,
  deriveUserId,
  issueSessionToken,
  signState,
  verifyState,
} = require("../Middleware/auth");
const { authenticateAdmin } = require("../Middleware/adminAuth");
const { issueAdminJwt } = require("../Service/adminSession.service");
const { getPublicKeyPem, hasKeys, RSA_KID } = require("../Service/crypto.service");
const { recordAudit } = require("../Service/audit.service");
const notificationService = require("../Service/notification.service");
const { getAdminOverview, getAdminFailures, getAdminUsers } = require("../Service/admin.service");
const rateLimit = require("express-rate-limit");

const router = express.Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OAUTH_STATE_COOKIE = "agrisense_oauth_state";

function json429(message) {
  return (_req, res) => res.status(429).json({ success: false, message });
}
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, handler: json429("Too many auth attempts. Please try again later.") });
const emailRequestLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 3, standardHeaders: true, legacyHeaders: false, handler: json429("Too many code requests. Please wait before trying again.") });
const emailVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, handler: json429("Too many code attempts. Please request a new code later.") });
const oauthLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, handler: json429("Too many OAuth requests. Please try again later.") });
const firmwareAdminLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, handler: json429("Too many firmware admin requests. Please try again later.") });
const firmwareDownloadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false, handler: json429("Too many firmware downloads. Please try again later.") });

function readCookie(req, name) {
  const cookies = String(req.headers.cookie || "").split(";");
  for (const entry of cookies) {
    const [key, ...rest] = entry.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function setCookie(res, name, value, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`,
  );
}

function authError(res, error) {
  const status = error.statusCode || 500;
  if (status >= 500) console.error("auth error:", error.message);
  return res.status(status).json({ success: false, message: error.message || "Authentication failed" });
}

async function issueAuthenticatedSession(res, user, provider, req) {
  const isAdmin = String(user?.role || "").toLowerCase() === "admin";
  // Admin sessions use RSA-signed JWT (RS256). Fallback to legacy token only if keys missing.
  if (isAdmin && hasKeys()) {
    return await issueAdminJwt(user, provider, req);
  }
  const token = issueSessionToken(user);
  void authService.recordSession(user.id, token, provider, req.get("user-agent"));
  return token;
}

router.post("/auth/session", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(404).json({ success: false, message: "Not found" });
  }
  const email = String(req.body?.email || "").trim().toLowerCase();
  const fullName = String(req.body?.fullName || "").trim();
  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ success: false, message: "Valid email is required" });
  }
  const user = { id: deriveUserId(email), email, fullName };
  return res.status(200).json({
    success: true,
    token: issueSessionToken(user),
    user,
  });
});

router.get("/auth/providers", (req, res) => {
  return res.status(200).json({ success: true, providers: authService.getAuthProviders() });
});

router.get("/auth/me", authenticate, async (req, res) => {
  try {
    const record = await authService.getAuthUser(req.authUser.id);
    const user = {
      id: req.authUser.id,
      email: req.authUser.email,
      fullName: record?.full_name || req.authUser.fullName || "",
      avatarUrl: record?.avatar_url || null,
      provider: record?.provider || req.authUser.provider || "session",
      role: record?.role || req.authUser.role || "user",
      tokenVersion: Number(record?.token_version || 0),
    };
    return res.status(200).json({ success: true, user });
  } catch (error) {
    return authError(res, error);
  }
});

router.post("/auth/logout-all", authenticate, async (req, res) => {
  try {
    await authService.revokeAllSessions(req.authUser.id);
    return res.status(200).json({ success: true, message: "All sessions signed out" });
  } catch (error) {
    return authError(res, error);
  }
});

router.get("/auth/jwks", (_req, res) => {
  const pem = getPublicKeyPem();
  if (!pem) return res.status(404).json({ success: false, message: "RSA public key not configured" });
  return res.status(200).json({ success: true, keys: [{ kid: RSA_KID, alg: "RS256", kty: "RSA", use: "sig", publicKeyPem: pem }] });
});

router.post("/auth/email/request-code", emailRequestLimiter, async (req, res) => {
  try {
    const result = await authService.requestEmailCode(req.body?.email);
    return res.status(200).json({
      success: true,
      delivered: result.delivered,
      devCode: result.devCode,
      expiresInMinutes: authService.CODE_TTL_MINUTES,
    });
  } catch (error) {
    return authError(res, error);
  }
});

router.post("/auth/email/verify-code", emailVerifyLimiter, async (req, res) => {
  try {
    const user = await authService.verifyEmailCode(
      req.body?.email,
      req.body?.code,
      req.body?.fullName,
    );
    return res.status(200).json({
      success: true,
      token: await issueAuthenticatedSession(res, user, "email", req),
      user,
    });
  } catch (error) {
    return authError(res, error);
  }
});

router.post("/auth/password/register", authLimiter, async (req, res) => {
  try {
    const user = await authService.registerPassword(
      req.body?.email,
      req.body?.password,
      req.body?.fullName,
    );
    return res.status(200).json({
      success: true,
      token: await issueAuthenticatedSession(res, user, "password", req),
      user,
    });
  } catch (error) {
    return authError(res, error);
  }
});

router.post("/auth/password/login", authLimiter, async (req, res) => {
  try {
    const user = await authService.loginPassword(req.body?.email, req.body?.password);
    return res.status(200).json({
      success: true,
      token: await issueAuthenticatedSession(res, user, "password", req),
      user,
    });
  } catch (error) {
    return authError(res, error);
  }
});

for (const provider of ["github", "google"]) {
  router.get(`/auth/${provider}`, oauthLimiter, (req, res) => {
    if (!authService.getAuthProviders()[provider]) {
      return res.status(503).json({ success: false, message: `${provider} sign-in is not configured` });
    }
    const nonce = crypto.randomBytes(16).toString("hex");
    const state = signState({ provider, nonce });
    setCookie(res, OAUTH_STATE_COOKIE, state, 600);
    return res.redirect(
      authService.getOAuthAuthorizeUrl(provider, state, req, req.query.login_hint),
    );
  });

  router.get(`/auth/${provider}/callback`, oauthLimiter, async (req, res) => {
    const frontend = authService.getFrontendOrigin(req);
    const callbackUrl = `${frontend}/auth/callback`;
    try {
      if (req.query.error) {
        const params = new URLSearchParams({ error: String(req.query.error) });
        return res.redirect(`${callbackUrl}?${params.toString()}`);
      }
      const stateToken = readCookie(req, OAUTH_STATE_COOKIE);
      const state = verifyState(stateToken);
      setCookie(res, OAUTH_STATE_COOKIE, "", 0);
      const code = String(req.query.code || "");
      if (!state || state.provider !== provider || !code || stateToken !== String(req.query.state || "")) {
        const params = new URLSearchParams({ error: "oauth_state_invalid" });
        return res.redirect(`${callbackUrl}?${params.toString()}`);
      }
      const accessToken = await authService.exchangeOAuthCode(provider, code, req);
      const profile = await authService.fetchOAuthProfile(provider, accessToken);
      const user = await authService.upsertAuthUser(profile);
      const sessionToken = await issueAuthenticatedSession(res, user, provider, req);
      const params = new URLSearchParams({ session: sessionToken, provider });
      return res.redirect(`${callbackUrl}?${params.toString()}`);
    } catch (error) {
      console.error("OAuth callback error:", error.message);
      const params = new URLSearchParams({ error: "oauth_failed" });
      return res.redirect(`${callbackUrl}?${params.toString()}`);
    }
  });
}

router.get("/firmware/latest", authenticate, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const release = await firmwareService.getLatestRelease();
    if (!release) {
      return res.status(404).json({ success: false, message: "No active firmware release" });
    }
    return res.status(200).json({
      success: true,
      version: release.version,
      channel: release.channel,
      sha256: release.sha256,
      sizeBytes: release.sizeBytes,
      minFlashMB: release.minFlashMB,
      supportedChip: release.supportedChip,
      downloadUrl: release.downloadUrl,
    });
  } catch (error) {
    console.error("getLatestRelease error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load firmware manifest" });
  }
});

async function serveActiveFirmware(req, res) {
  try {
    const result = await firmwareService.downloadActiveFirmware();
    if (!result) {
      return res.status(404).json({ success: false, message: "No active firmware release" });
    }
    if (
      result.release.pathname &&
      !(await firmwareService.canReadBlob(req.authUser.id, result.release.pathname))
    ) {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }
    void recordAudit(req, { action: "firmware.download", targetType: "firmware_release", targetId: result.release.id, status: "ok", metadata: { version: result.release.version } });
    res.set({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Firmware-Version": result.release.version,
      "X-Firmware-Sha256": result.release.sha256,
      "X-Content-Type-Options": "nosniff",
    });
    return result.stream.pipe(res);
  } catch (error) {
    console.error("downloadActiveFirmware error:", error.message);
    const status = error.statusCode || 502;
    return res.status(status).json({ success: false, message: "Firmware download unavailable" });
  }
}

router.get("/firmware/latest.bin", authenticate, firmwareDownloadLimiter, serveActiveFirmware);
router.get("/firmware/download", authenticate, firmwareDownloadLimiter, serveActiveFirmware);

router.get("/firmware/releases", authenticate, requireAdmin, async (_req, res) => {
  try {
    const releases = await firmwareService.listReleases();
    return res.status(200).json({ success: true, data: releases });
  } catch (error) {
    console.error("listReleases error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load firmware releases" });
  }
});

router.post(
  "/firmware/upload",
  authenticate,
  requireAdmin,
  firmwareAdminLimiter,
  express.raw({ type: ["application/octet-stream", "application/x-binary"], limit: "8mb" }),
  async (req, res) => {
    try {
      const version = String(req.query.version || req.body?.version || "");
      const channel = String(req.query.channel || "prod");
      const originalName = String(req.query.filename || req.headers["x-firmware-filename"] || "");
      const patchNotes = String(req.query.patchNotes || req.headers["x-firmware-notes"] || "").slice(0, 2000);
      const buffer = Buffer.isBuffer(req.body) ? req.body : null;
      const result = await firmwareService.uploadRelease({
        versionInput: version,
        channel,
        buffer,
        originalName,
        uploadedBy: req.authUser.id,
        patchNotes,
      });
      await recordAudit(req, { action: "firmware.upload", targetType: "firmware_release", targetId: result.release?.id, status: "ok", message: result.skipped ? "Skipped duplicate" : "Uploaded", metadata: { version, channel, skipped: result.skipped } });
      const status = result.skipped ? 200 : 201;
      return res.status(status).json({ success: true, ...result });
    } catch (error) {
      await recordAudit(req, { action: "firmware.upload", targetType: "firmware_release", status: "error", message: error.message });
      if (error.statusCode) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      console.error("uploadRelease error:", error.message);
      return res.status(500).json({ success: false, message: "Failed to upload firmware" });
    }
  },
);

router.post("/firmware/:id/confirm", authenticate, requireAdmin, firmwareAdminLimiter, async (req, res) => {
  try {
    const result = await firmwareService.confirmRelease(req.params.id);
    await recordAudit(req, { action: "firmware.confirm", targetType: "firmware_release", targetId: req.params.id, status: "ok" });
    // Fan-out firmware update notifications after confirm (active release)
    try {
      const rel = result.release;
      if (rel && (rel.status === "active" || rel.isActive)) {
        const [devices] = await require("../config/db").execute(
          `SELECT DISTINCT owner_user_id FROM devices WHERE owner_user_id IS NOT NULL AND owner_user_id <> '' AND (firmware_version IS NULL OR firmware_version <> ?)`,
          [rel.version]
        );
        const patchNotes = rel.patchNotes || null;
        for (const d of devices) {
          await notificationService.createNotification({
            userId: d.owner_user_id,
            type: "firmware_update",
            severity: "info",
            title: `New ESP32 Firmware ${rel.version} Available`,
            message: `A new firmware release is ready.${patchNotes ? ` ${patchNotes}` : ""} Open Help to flash your device.`,
            metadata: { version: rel.version, sha256: rel.sha256, patchNotes, minFlashMB: rel.minFlashMB, actionUrl: "/dashboard/help" },
          });
        }
      }
    } catch (notifyErr) {
      console.error("firmware notification fanout skipped:", notifyErr.message);
    }
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    await recordAudit(req, { action: "firmware.confirm", targetType: "firmware_release", targetId: req.params.id, status: "error", message: error.message });
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    console.error("confirmRelease error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to confirm firmware release" });
  }
});

router.post("/firmware/rollback", authenticate, requireAdmin, firmwareAdminLimiter, async (req, res) => {
  try {
    const result = await firmwareService.rollbackToBackup();
    await recordAudit(req, { action: "firmware.rollback", targetType: "firmware_release", targetId: result.release?.id, status: "ok" });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    console.error("rollbackRelease error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to roll back firmware" });
  }
});

router.delete("/firmware/backup/:id", authenticate, requireAdmin, firmwareAdminLimiter, async (req, res) => {
  try {
    const result = await firmwareService.deleteBackup(req.params.id);
    await recordAudit(req, { action: "firmware.delete_backup", targetType: "firmware_release", targetId: req.params.id, status: "ok" });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    await recordAudit(req, { action: "firmware.delete_backup", targetType: "firmware_release", targetId: req.params.id, status: "error", message: error.message });
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    console.error("deleteBackup error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to delete backup firmware" });
  }
});

router.get("/devices/by-mac/:mac", async (req, res) => {
  try {
    const device = await deviceService.getDeviceByMac(req.params.mac);
    if (!device) {
      return res.status(404).json({ success: false, message: "Device not found" });
    }
    return res.status(200).json({
      success: true,
      data: device,
      owner: {
        id: device.owner_user_id || null,
        name: device.owner_name || null,
      },
    });
  } catch (error) {
    console.error("getDeviceByMac error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load device" });
  }
});

router.post("/devices/register", authenticate, async (req, res) => {
  try {
    const body = req.body || {};
    const device = await deviceService.registerOwnedDevice(
      {
        macAddress: body.macAddress,
        deviceName: body.deviceName,
        locationLabel: body.locationLabel,
        firmwareVersion: body.firmwareVersion,
        chipModel: body.chipModel,
      },
      req.authUser
    );
    return res.status(201).json({ success: true, data: device });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error("registerOwnedDevice error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to register device" });
  }
});

router.patch("/devices/:mac/config", authenticate, async (req, res) => {
  try {
    const body = req.body || {};
    const device = await deviceService.updateDeviceConfigByMac(
      req.params.mac,
      { deviceName: body.deviceName, locationLabel: body.locationLabel },
      req.authUser
    );
    if (!device) {
      return res.status(404).json({ success: false, message: "Device not found" });
    }
    return res.status(200).json({ success: true, data: device });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error("updateDeviceConfigByMac error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to update device config" });
  }
});

// ---- Notifications (authenticated user, own data only) ----
router.get("/notifications", authenticate, async (req, res) => {
  try {
    const unreadOnly = String(req.query.unreadOnly || "false") === "true";
    const limit = Math.min(Number(req.query.limit || 20), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const data = await notificationService.listNotifications(req.authUser.id, { unreadOnly, limit, offset });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error("notifications list error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load notifications" });
  }
});

router.get("/notifications/stream", authenticate, async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, at: Date.now() })}\n\n`);
  notificationService.subscribeUser(req.authUser.id, res);
  req.on("close", () => { try { res.end(); } catch {} });
});

router.patch("/notifications/read-all", authenticate, async (req, res) => {
  try {
    await notificationService.markAllRead(req.authUser.id);
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to mark notifications read" });
  }
});

router.patch("/notifications/:id/read", authenticate, async (req, res) => {
  try {
    const result = await notificationService.markRead(req.authUser.id, req.params.id);
    if (result.notFound) return res.status(404).json({ success: false, message: "Notification not found" });
    if (result.forbidden) return res.status(403).json({ success: false, message: "Forbidden" });
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to mark notification read" });
  }
});

router.get("/notifications/preferences", authenticate, async (req, res) => {
  try {
    const prefs = await notificationService.getPreferences(req.authUser.id);
    return res.status(200).json({ success: true, preferences: prefs });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to load preferences" });
  }
});

router.patch("/notifications/preferences", authenticate, async (req, res) => {
  try {
    const prefs = await notificationService.upsertPreferences(req.authUser.id, req.body || {});
    return res.status(200).json({ success: true, preferences: prefs });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to update preferences" });
  }
});

const adminReadLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, handler: json429("Too many admin requests. Please try again later.") });

// ---- Admin (RSA-authenticated, admin-only) ----
router.get("/admin/overview", authenticateAdmin, adminReadLimiter, async (_req, res) => {
  try {
    const data = await getAdminOverview();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("admin overview error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load admin overview" });
  }
});

router.get("/admin/failures", authenticateAdmin, adminReadLimiter, async (req, res) => {
  try {
    const data = await getAdminFailures({ limit: req.query.limit, offset: req.query.offset });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error("admin failures error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load failures" });
  }
});

router.get("/admin/audit-logs", authenticateAdmin, adminReadLimiter, async (req, res) => {
  try {
    const items = await (require("../Service/audit.service")).getAuditLogs({
      limit: req.query.limit, offset: req.query.offset, action: req.query.action, status: req.query.status,
    });
    return res.status(200).json({ success: true, items });
  } catch (error) {
    console.error("admin audit error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load audit logs" });
  }
});

router.get("/admin/users", authenticateAdmin, adminReadLimiter, async (req, res) => {
  try {
    const data = await getAdminUsers({ limit: req.query.limit, offset: req.query.offset, q: req.query.q });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error("admin users error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load users" });
  }
});

router.get("/admin/notifications/stats", authenticateAdmin, adminReadLimiter, async (_req, res) => {
  try {
    const stats = await notificationService.getNotificationStats24h();
    return res.status(200).json({ success: true, ...stats, emailDeliveryFailures24h: 0 });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to load notification stats" });
  }
});

router.post("/admin/notifications/test", authenticateAdmin, firmwareAdminLimiter, async (req, res) => {
  try {
    const targetUserId = String(req.body?.userId || req.authUser.id);
    const notif = await notificationService.createNotification({
      userId: targetUserId,
      type: "system_alert",
      severity: "info",
      title: "Test Admin Alert",
      message: String(req.body?.message || "This is a test notification from AgriSense admin console."),
      metadata: { source: "admin_test", at: new Date().toISOString() },
    });
    await recordAudit(req, { action: "notification.test", targetType: "user", targetId: targetUserId, status: "ok" });
    return res.status(200).json({ success: true, notification: notif });
  } catch (error) {
    console.error("admin test notification error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to send test notification" });
  }
});

module.exports = router;
