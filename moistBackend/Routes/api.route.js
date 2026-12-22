const crypto = require("crypto");
const express = require("express");
const deviceService = require("../Service/device.service");
const firmwareService = require("../Service/firmware.service");
const authService = require("../Service/auth.service");
const {
  authenticate,
  deriveUserId,
  issueSessionToken,
  signState,
  verifyState,
} = require("../Middleware/auth");

const router = express.Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OAUTH_STATE_COOKIE = "agrisense_oauth_state";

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

router.post("/auth/session", (req, res) => {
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

router.post("/auth/email/request-code", async (req, res) => {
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

router.post("/auth/email/verify-code", async (req, res) => {
  try {
    const user = await authService.verifyEmailCode(
      req.body?.email,
      req.body?.code,
      req.body?.fullName,
    );
    return res.status(200).json({
      success: true,
      token: issueSessionToken(user),
      user,
    });
  } catch (error) {
    return authError(res, error);
  }
});

for (const provider of ["github", "google"]) {
  router.get(`/auth/${provider}`, (req, res) => {
    if (!authService.getAuthProviders()[provider]) {
      return res.status(503).json({ success: false, message: `${provider} sign-in is not configured` });
    }
    const nonce = crypto.randomBytes(16).toString("hex");
    const state = signState({ provider, nonce });
    setCookie(res, OAUTH_STATE_COOKIE, state, 600);
    return res.redirect(authService.getOAuthAuthorizeUrl(provider, state, req));
  });

  router.get(`/auth/${provider}/callback`, async (req, res) => {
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
      const sessionToken = issueSessionToken(user);
      const params = new URLSearchParams({ session: sessionToken, provider });
      return res.redirect(`${callbackUrl}?${params.toString()}`);
    } catch (error) {
      console.error("OAuth callback error:", error.message);
      const params = new URLSearchParams({ error: "oauth_failed" });
      return res.redirect(`${callbackUrl}?${params.toString()}`);
    }
  });
}

router.get("/firmware/latest", async (req, res) => {
  try {
    const release = await firmwareService.getLatestRelease();
    if (!release) {
      return res.status(404).json({ success: false, message: "No active firmware release" });
    }
    return res.status(200).json({ success: true, ...release });
  } catch (error) {
    console.error("getLatestRelease error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load firmware manifest" });
  }
});

router.get("/firmware/download", async (req, res) => {
  try {
    const result = await firmwareService.downloadActiveFirmware();
    if (!result) {
      return res.status(404).json({ success: false, message: "No active firmware release" });
    }
    res.set({
      "Content-Type": "application/octet-stream",
      "Content-Length": String(result.buffer.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Firmware-Version": result.release.version,
      "X-Firmware-Sha256": result.release.sha256,
    });
    return res.status(200).send(result.buffer);
  } catch (error) {
    console.error("downloadActiveFirmware error:", error.message);
    return res.status(502).json({ success: false, message: "Firmware download unavailable" });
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

module.exports = router;
